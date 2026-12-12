"""The drain of erased patients' files against a real object store (TASK-253, SR-024 AC 9).

Skipped unless ``OBJECT_STORE_INTEGRATION=1`` (see test_object_store_sse.py for how the store is
started). The pending rows live in a PostgreSQL container; the store is the real one, reached with
the real ``ObjectStorageClient``, so what the fake-store tests assume is checked here: a delete
removes an object (and only that one), a missing key is not an error, and an unreachable store is
an error whose text carries the key, which the log must not.
"""

from __future__ import annotations

import io
import logging
import os
import uuid
from unittest.mock import patch

import boto3
import pytest
from botocore.exceptions import ClientError
from sqlalchemy import select

import app.identity.object_deletion as od
import tests.api.test_erasure_rekeying as base
from app.core.config import get_settings
from app.core.object_storage import ObjectStorageClient
from app.db.models.pending_object_deletion import PendingObjectDeletion
from tests.fake_key_store import DrainLoopThread, wait_until

pytestmark = [
    pytest.mark.object_store,
    pytest.mark.skipif(
        os.environ.get("OBJECT_STORE_INTEGRATION") != "1",
        reason="needs a real object store: set OBJECT_STORE_INTEGRATION=1",
    ),
]

# The root conftest overwrites OBJECT_STORE_* with fake values for every test; keep the real ones.
_REAL_STORE_ENV = {k: v for k, v in os.environ.items() if k.startswith("OBJECT_STORE_")}


@pytest.fixture(autouse=True)
def _real_store_settings(monkeypatch: pytest.MonkeyPatch) -> None:
    for name, value in _REAL_STORE_ENV.items():
        monkeypatch.setenv(name, value)
    get_settings.cache_clear()


# The PostgreSQL container, session factory and world of the TASK-116 erasure tests
pg_engine = base.pg_engine
factory = base.factory
world = base.world


@pytest.fixture
def raw_client():
    settings = get_settings()
    return boto3.client(
        "s3",
        endpoint_url=settings.object_store_endpoint,
        aws_access_key_id=settings.object_store_access_key.get_secret_value(),
        aws_secret_access_key=settings.object_store_secret_key.get_secret_value(),
    )


def _count_pending(factory) -> int:
    with factory() as s:
        return len(s.scalars(select(PendingObjectDeletion)).all())


def _exists(raw_client, key: str) -> bool:
    try:
        raw_client.head_object(Bucket=get_settings().object_store_bucket, Key=key)
    except ClientError as exc:
        if exc.response["Error"]["Code"] in ("404", "NoSuchKey", "NotFound"):
            return False
        raise
    return True


def _put(key: str, data: bytes = b"scan") -> None:
    ObjectStorageClient().put_object(key, io.BytesIO(data), len(data), "application/pdf")


def _keys() -> tuple[list[str], str]:
    patient = uuid.uuid4()
    return (
        [f"attachments/{patient}/{uuid.uuid4()}/scan-{i}.pdf" for i in range(3)],
        f"attachments/{uuid.uuid4()}/{uuid.uuid4()}/other.pdf",
    )


def test_the_drain_deletes_the_patients_objects_and_leaves_another_patients(
    factory, raw_client
) -> None:
    """AC 1 against the real store: the patient's objects are gone, the other patient's remain, a
    key that was never stored (or deleted already) is not an error, and no row is left."""
    patient_keys, other_key = _keys()
    never_stored = f"attachments/{uuid.uuid4()}/{uuid.uuid4()}/missing.pdf"
    for key in [*patient_keys, other_key]:
        _put(key)
    with factory() as s:
        s.add_all(PendingObjectDeletion(storage_key=k) for k in [*patient_keys, never_stored])
        s.commit()

    try:
        result = od.drain_pending_deletions()

        assert (result.deleted, result.failed) == (4, 0)
        assert not any(_exists(raw_client, k) for k in patient_keys)
        assert _exists(raw_client, other_key)
        with factory() as s:
            assert s.scalars(select(PendingObjectDeletion)).all() == []
    finally:
        raw_client.delete_object(Bucket=get_settings().object_store_bucket, Key=other_key)


def test_an_unreachable_store_keeps_the_rows_logs_no_key_and_is_retried(
    factory, raw_client, monkeypatch, caplog
) -> None:
    """AC 2 against the real client: the failure text of an unreachable endpoint carries the key
    (botocore names the URL); the log holds the class and the row id only. Once the store is back,
    the next pass deletes the file."""
    patient_keys, _ = _keys()
    _put(patient_keys[0])
    with factory() as s:
        s.add(PendingObjectDeletion(storage_key=patient_keys[0]))
        s.commit()

    monkeypatch.setenv("OBJECT_STORE_ENDPOINT", "http://127.0.0.1:1")
    get_settings.cache_clear()
    with caplog.at_level(logging.INFO, logger=od.logger.name):
        down = od.drain_pending_deletions()
    monkeypatch.setenv("OBJECT_STORE_ENDPOINT", _REAL_STORE_ENV["OBJECT_STORE_ENDPOINT"])
    get_settings.cache_clear()

    assert (down.deleted, down.failed) == (0, 1)
    assert "EndpointConnectionError" in caplog.text
    assert patient_keys[0] not in caplog.text and "attachments/" not in caplog.text
    assert _exists(raw_client, patient_keys[0])

    up = od.drain_pending_deletions()

    assert (up.deleted, up.failed) == (1, 0)
    assert not _exists(raw_client, patient_keys[0])


def test_after_an_erasure_through_the_api_the_patients_objects_are_gone(
    world, raw_client, monkeypatch
) -> None:
    """AC 1 against the real store, end to end: the erasure request's background step deletes
    the patient's objects from SeaweedFS; the other patient's objects are still there."""
    monkeypatch.setattr(od, "_default_store", ObjectStorageClient)
    every = [*world.patient_keys, *world.other_keys]
    for key in every:
        _put(key)

    try:
        with patch(base._DELAY), DrainLoopThread():
            response = world.erase(world.patient)
            assert wait_until(lambda: not _exists(raw_client, world.patient_keys[-1]))
            assert wait_until(lambda: _count_pending(world.factory) == 0)

        assert response.status_code == 200
        assert not any(_exists(raw_client, k) for k in world.patient_keys)
        assert all(_exists(raw_client, k) for k in world.other_keys)
        with world.factory() as s:
            assert s.scalars(select(PendingObjectDeletion)).all() == []
    finally:
        for key in every:
            raw_client.delete_object(Bucket=get_settings().object_store_bucket, Key=key)
