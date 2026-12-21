"""TASK-116 (real DB): the storage of the re-keyed clinical data.

SR-022 AC 2 and AC 8 (the new column is encrypted and covered by the key rotation), SR-024 AC 9
(the account lock), ADR-0017 (the runtime role can use the new table), ADR-0027, migration 0013.
"""

from __future__ import annotations

import base64
import io
import json
import os
import uuid
from collections.abc import Callable, Iterator
from pathlib import Path
from unittest.mock import MagicMock

import pytest
import sqlalchemy as sa
from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.config import Config
from alembic.runtime.migration import MigrationContext
from pydantic import SecretStr
from sqlalchemy import Engine, create_engine, inspect, text
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import sessionmaker
from testcontainers.postgres import PostgresContainer

import app.db.crypto as crypto_mod
import app.db.reencrypt as reencrypt
from app.db import roles
from app.db.models.account import Account, AccountStatus, UserType
from app.db.models.anonymized_dataset import AnonymizedDataset
from app.db.models.base import Base
from app.db.repositories.account_repo import AccountRepository
from app.identity.erasure import retrieval_payload
from postgres_image import POSTGRES_IMAGE

_DOCKER_SOCKET = os.path.expanduser("~/.docker/run/docker.sock")
if os.path.exists(_DOCKER_SOCKET) and not os.environ.get("DOCKER_HOST"):
    os.environ["DOCKER_HOST"] = f"unix://{_DOCKER_SOCKET}"

_BACKEND_DIR = Path(__file__).parent.parent.parent
_RUNTIME_USER = "medhub_app"
_RUNTIME_PASSWORD = "runtime-pw-4k9x2m7q"
KEYS = {name: os.urandom(32) for name in ("k1", "k2")}
ENTRIES = [
    {"month": "2024-03", "text": "Chest pain é中", "files": [
        {"content_type": "image/png", "size": 512, "removed": True}
    ]},
    {"month": "2025-01", "text": "Review", "files": []},
]  # fmt: skip


# ----- migration 0013 and the runtime role ------------------------------------------------------


@pytest.fixture(scope="module")
def migrated_url() -> Iterator[str]:
    with PostgresContainer(POSTGRES_IMAGE) as container:
        yield container.get_connection_url()


@pytest.fixture
def cfg(migrated_url: str) -> Config:
    c = Config(str(_BACKEND_DIR / "alembic.ini"))
    c.set_main_option("script_location", str(_BACKEND_DIR / "app" / "db" / "alembic"))
    c.set_main_option("sqlalchemy.url", migrated_url)
    return c


def _tables(engine: Engine) -> set[str]:
    return set(inspect(engine).get_table_names())


def _columns(engine: Engine, table: str) -> set[str]:
    return {c["name"] for c in inspect(engine).get_columns(table)}


def test_upgrade_and_downgrade_0013_on_a_populated_database(migrated_url: str, cfg: Config):
    engine = create_engine(migrated_url)
    try:
        command.upgrade(cfg, "0012")
        assert "pending_object_deletion" not in _tables(engine)
        assert "clinical_entries" not in _columns(engine, "anonymized_dataset")
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM anonymized_dataset"))
            conn.execute(
                text(
                    "INSERT INTO anonymized_dataset (id, code_hash, payload, retention_deadline) "
                    "VALUES (gen_random_uuid(), 'h', "
                    '\'{"original_user_type": "PATIENT"}\', now())'
                )
            )

        command.upgrade(cfg, "0013")
        assert "pending_object_deletion" in _tables(engine)
        assert _columns(engine, "pending_object_deletion") == {"id", "storage_key", "created_at"}
        assert "clinical_entries" in _columns(engine, "anonymized_dataset")
        with engine.connect() as conn:  # the existing row is kept, with no clinical entries
            assert (
                conn.execute(text("SELECT clinical_entries FROM anonymized_dataset")).scalar()
                is None
            )

        command.downgrade(cfg, "0012")
        assert "pending_object_deletion" not in _tables(engine)
        assert "clinical_entries" not in _columns(engine, "anonymized_dataset")
        with engine.connect() as conn:
            assert conn.execute(text("SELECT count(*) FROM anonymized_dataset")).scalar() == 1

        command.upgrade(cfg, "0013")
        with engine.connect() as conn:
            assert conn.execute(text("SELECT version_num FROM alembic_version")).scalar() == "0013"
    finally:
        engine.dispose()


def test_upgrade_and_downgrade_0014_on_a_populated_table(migrated_url: str, cfg: Config):
    """TASK-253 (QA M-1): ``attempts`` is added with default 0 to the rows already pending, and
    the downgrade drops it and keeps the keys."""
    engine = create_engine(migrated_url)
    try:
        command.upgrade(cfg, "0013")
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM pending_object_deletion"))
            conn.execute(
                text(
                    "INSERT INTO pending_object_deletion (id, storage_key) "
                    "VALUES (gen_random_uuid(), 'attachments/x/y/z.dcm')"
                )
            )
        assert "attempts" not in _columns(engine, "pending_object_deletion")

        command.upgrade(cfg, "0014")
        assert "attempts" in _columns(engine, "pending_object_deletion")
        with engine.connect() as conn:
            assert conn.execute(text("SELECT attempts FROM pending_object_deletion")).scalar() == 0

        command.downgrade(cfg, "0013")
        assert "attempts" not in _columns(engine, "pending_object_deletion")
        with engine.connect() as conn:
            keys = conn.execute(text("SELECT storage_key FROM pending_object_deletion")).scalars()
            assert list(keys) == ["attachments/x/y/z.dcm"]

        command.upgrade(cfg, "head")
        with engine.connect() as conn:
            assert conn.execute(text("SELECT version_num FROM alembic_version")).scalar() == "0016"
        with engine.begin() as conn:  # the database is shared with the tests that follow
            conn.execute(text("DELETE FROM pending_object_deletion"))
    finally:
        engine.dispose()


def test_the_orm_and_the_migrations_agree_at_head(migrated_url: str, cfg: Config):
    command.upgrade(cfg, "head")
    engine = create_engine(migrated_url)
    try:
        with engine.connect() as conn:
            assert compare_metadata(MigrationContext.configure(conn), Base.metadata) == []
    finally:
        engine.dispose()


def test_the_runtime_role_can_use_the_new_table_and_column(migrated_url: str, cfg: Config):
    """ADR-0017: ``app.db.roles`` grants every table of the schema, so no migration names the role.
    Connected as that role: insert, select, delete a pending key; write and read the column."""
    command.upgrade(cfg, "head")
    owner = create_engine(migrated_url)
    try:
        roles.apply(owner, _RUNTIME_USER, _RUNTIME_PASSWORD)
        runtime = create_engine(owner.url.set(username=_RUNTIME_USER, password=_RUNTIME_PASSWORD))
        try:
            with runtime.begin() as conn:
                conn.execute(
                    text(
                        "INSERT INTO pending_object_deletion (id, storage_key) "
                        "VALUES (gen_random_uuid(), 'attachments/x/y/z.dcm')"
                    )
                )
            with runtime.begin() as conn:
                assert (
                    conn.execute(text("SELECT count(*) FROM pending_object_deletion")).scalar() == 1
                )
                conn.execute(text("UPDATE anonymized_dataset SET clinical_entries = 'x'"))
                conn.execute(text("DELETE FROM pending_object_deletion"))
                assert (
                    conn.execute(text("SELECT count(*) FROM pending_object_deletion")).scalar() == 0
                )
        finally:
            runtime.dispose()
    finally:
        owner.dispose()


# ----- the account lock -------------------------------------------------------------------------


@pytest.fixture(scope="module")
def pg_engine() -> Iterator[Engine]:
    with PostgresContainer(POSTGRES_IMAGE) as container:
        engine = create_engine(container.get_connection_url())
        Base.metadata.create_all(engine)
        yield engine
        Base.metadata.drop_all(engine)
        engine.dispose()


@pytest.fixture
def clean(pg_engine: Engine) -> Iterator[Engine]:
    yield pg_engine
    with pg_engine.begin() as conn:
        conn.execute(text("TRUNCATE anonymized_dataset, clinical_entry, account CASCADE"))


def _insert_entry(conn, patient: uuid.UUID, doctor: uuid.UUID) -> None:
    conn.execute(
        text(
            "INSERT INTO clinical_entry (id, patient_id, author_doctor_id, occurred_at, "
            "description) VALUES (gen_random_uuid(), :p, :d, now(), 'x')"
        ),
        {"p": patient, "d": doctor},
    )


def test_the_lock_holds_back_a_new_entry_for_the_patient_until_the_transaction_ends(
    clean: Engine,
):
    """SR-024 AC 9: while the erasure holds the account row, no entry can be added for the patient
    (a foreign-key insert needs a share of that row), so none can slip in after the read."""
    maker = sessionmaker(bind=clean)
    with maker() as s:
        patient = Account(
            email="p@example.com", user_type=UserType.PATIENT, status=AccountStatus.ACTIVE
        )
        doctor = Account(
            email="d@example.com", user_type=UserType.DOCTOR, status=AccountStatus.ACTIVE
        )
        s.add_all([patient, doctor])
        s.commit()
        patient_id, doctor_id = patient.id, doctor.id

    holder = maker()
    try:
        assert AccountRepository(holder).get_by_id_for_update(patient_id) is not None
        with clean.connect() as other:
            other.execute(text("SET lock_timeout = '500ms'"))
            with pytest.raises(OperationalError) as caught:
                _insert_entry(other, patient_id, doctor_id)
            assert "lock" in str(caught.value.orig).lower()
        holder.rollback()
        with clean.begin() as other:  # after the transaction ended the insert goes through
            _insert_entry(other, patient_id, doctor_id)
    finally:
        holder.close()


# ----- the key rotation covers the column -------------------------------------------------------


def _b64(key: bytes) -> str:
    return base64.urlsafe_b64encode(key).decode()


@pytest.fixture
def configure(monkeypatch: pytest.MonkeyPatch) -> Callable[..., None]:
    def _configure(current: str, *retired: str) -> None:
        settings = MagicMock()
        settings.at_rest_encryption_key = SecretStr(_b64(KEYS[current]))
        settings.at_rest_encryption_key_id = current
        settings.at_rest_encryption_retired_keys = (
            SecretStr(",".join(f"{r}:{_b64(KEYS[r])}" for r in retired)) if retired else None
        )
        monkeypatch.setattr(crypto_mod, "get_settings", lambda: settings)

    return _configure


def _raw(engine: Engine) -> str:
    with engine.connect() as conn:
        return conn.execute(text("SELECT clinical_entries FROM anonymized_dataset")).scalar_one()


def test_a_value_written_under_the_old_key_reads_after_the_rotation(clean: Engine, configure):
    """SR-022 AC 8: the column is found by the rotation command and converted; the application's
    own read path returns the same entries before and after."""
    configure("k1")
    with sessionmaker(bind=clean).begin() as s:
        s.add(
            AnonymizedDataset(
                code_hash="h",
                payload={"original_user_type": "PATIENT"},
                retention_deadline=sa.func.now(),
                clinical_entries=json.dumps(ENTRIES, ensure_ascii=False),
            )
        )
    assert _raw(clean).startswith("mh1:k1:")

    configure("k2", "k1")  # the rotation: new current key, old key retired
    assert reencrypt.check(clean, out=io.StringIO()) == reencrypt.EXIT_PENDING
    out = io.StringIO()
    assert reencrypt.apply(clean, out=out) == reencrypt.EXIT_OK
    assert "anonymized_dataset.clinical_entries before: k1=1" in out.getvalue()
    assert _raw(clean).startswith("mh1:k2:")

    configure("k2")  # the old key is gone: only the converted value reads
    with sessionmaker(bind=clean)() as s:
        dataset = s.execute(sa.select(AnonymizedDataset)).scalars().one()
        assert retrieval_payload(dataset)["clinical_entries"] == ENTRIES


def test_listing_the_datasets_does_not_decrypt_the_clinical_entries(clean: Engine, configure):
    """The retrieval scans every dataset for the code: the column is read only for the match."""
    configure("k1")
    with sessionmaker(bind=clean).begin() as s:
        s.add(
            AnonymizedDataset(
                code_hash="h",
                payload={},
                retention_deadline=sa.func.now(),
                clinical_entries="[]",
            )
        )
    with sessionmaker(bind=clean)() as s:
        dataset = s.execute(sa.select(AnonymizedDataset)).scalars().one()
        assert "clinical_entries" in inspect(dataset).unloaded
        assert "clinical_entries" not in dataset.payload


def test_a_dataset_without_clinical_entries_returns_its_payload_unchanged():
    dataset = AnonymizedDataset(code_hash="h", payload={"original_user_type": "DOCTOR"})
    dataset.clinical_entries = None
    assert retrieval_payload(dataset) == {"original_user_type": "DOCTOR"}
