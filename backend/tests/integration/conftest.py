"""The composed runtime for the integration flows (TASK-110, CR-012 plan row 9).

``stack`` runs the real application (``create_app()``) with the real ``get_db`` against a
PostgreSQL container and the real Redis client against a Redis container, both started from the
images pinned for the shipped stack. Clients log in through ``POST /api/v1/auth/login`` and send
the CSRF token the login set. Three things stand outside the application and are the only
substitutes:

* the broker: ``celery_messages`` builds every task message for real and stops before the broker.
  The only mail the flows read is what the application hands to Celery (the activation token and
  the retrieval code, as the encrypted arguments the worker would open);
* the object store: ``MemoryObjectStore`` answers ``ObjectStorageClient``, which needs a SeaweedFS
  that the object-store job runs (``-m object_store``) and this suite does not start;
* the clock: a flow that needs a deadline in the past moves the stored deadline (SQL ``UPDATE``).

Nothing in ``app/`` is patched except those three seams. Two things do not run: the
``TestClient`` is never entered, so the application's start-up (module registry sync, the file
deletion loop) does not run; the file deletion is called directly (``Stack.drain``) and the Celery
tasks a flow runs are executed in-process with ``.apply()``.
"""

from __future__ import annotations

import hashlib
import io
import secrets
import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from typing import Any

import pytest
import redis
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker
from testcontainers.core.container import DockerContainer
from testcontainers.core.wait_strategies import LogMessageWaitStrategy
from testcontainers.postgres import PostgresContainer

import app.db.models  # noqa: F401 — register all models
from app.auth.password import PasswordService
from app.db.crypto import decrypt
from app.db.models.account import Account, AccountStatus, UserType
from app.db.models.audit import AuditLog
from app.db.models.base import Base
from app.identity.object_deletion import DrainResult, drain_pending_deletions
from app.main import create_app
from postgres_image import POSTGRES_IMAGE
from redis_image import pinned_redis_image

PASSWORD = "Correct-Horse-Battery-9!"

_TABLES = (
    "audit_log",
    "pending_object_deletion",
    "anonymized_dataset",
    "in_app_notification",
    "password_history",
    "appointment",
    "attachment",
    "clinical_entry",
    "consent_grant",
    "group_membership",
    "account",
)


@pytest.fixture(scope="session")
def pg_engine() -> Iterator[Engine]:
    with PostgresContainer(POSTGRES_IMAGE) as container:
        engine = create_engine(container.get_connection_url())
        Base.metadata.create_all(engine)
        yield engine
        Base.metadata.drop_all(engine)
        engine.dispose()


@pytest.fixture(scope="session")
def redis_url() -> Iterator[str]:
    """The pinned Redis with a password, as the shipped stack runs it (SR-041 AC 7, TASK-272)."""
    password = secrets.token_hex(16)
    container = (
        DockerContainer(pinned_redis_image())
        .with_command(f"redis-server --requirepass {password}")
        .with_exposed_ports(6379)
        .waiting_for(LogMessageWaitStrategy("Ready to accept connections"))
    )
    with container:
        host = container.get_container_host_ip()
        yield f"redis://:{password}@{host}:{int(container.get_exposed_port(6379))}/0"


class MemoryObjectStore:
    """The part of ``ObjectStorageClient`` the flows use, held in memory."""

    def __init__(self) -> None:
        self.objects: dict[str, bytes] = {}

    def put_object(self, key: str, fileobj: Any, size: int, content_type: str) -> None:
        data = fileobj.read()
        assert len(data) == size
        self.objects[key] = data

    def get_object(self, key: str) -> bytes:
        return self.objects[key]

    def get_object_stream(
        self, key: str, if_match: str | None = None
    ) -> tuple[Iterator[bytes], str]:
        data = self.objects[key]
        etag = '"' + hashlib.md5(data, usedforsecurity=False).hexdigest() + '"'
        return iter([data]), etag

    def delete_object(self, key: str) -> None:
        self.objects.pop(key, None)

    def delete_object_or_raise(self, key: str) -> None:
        self.objects.pop(key, None)


class Api:
    """One signed-in (or anonymous) client of the application."""

    def __init__(self, application: Any) -> None:
        # https: the session and CSRF cookies are Secure
        self.http = TestClient(
            application, base_url="https://testserver", raise_server_exceptions=False
        )

    def login(self, email: str, password: str = PASSWORD) -> Any:
        response = self.http.post("/api/v1/auth/login", json={"email": email, "password": password})
        csrf = self.http.cookies.get("medhub_csrf")
        if response.status_code == 200:
            assert csrf, "login set no CSRF cookie"
            self.http.headers["X-CSRF-Token"] = csrf
        return response

    @property
    def session_cookie(self) -> str | None:
        return self.http.cookies.get("medhub_session")

    def get(self, path: str, **kwargs: Any) -> Any:
        return self.http.get(f"/api/v1{path}", **kwargs)

    def post(self, path: str, **kwargs: Any) -> Any:
        return self.http.post(f"/api/v1{path}", **kwargs)

    def delete(self, path: str, **kwargs: Any) -> Any:
        return self.http.request("DELETE", f"/api/v1{path}", **kwargs)


class Stack:
    def __init__(
        self,
        application: Any,
        factory: sessionmaker[Session],
        store: MemoryObjectStore,
        messages: Any,
        redis_client: redis.Redis,  # type: ignore[type-arg]
    ) -> None:
        self.application = application
        self.factory = factory
        self.store = store
        self.messages = messages
        self.redis = redis_client

    # accounts -----------------------------------------------------------------------------

    def seed(
        self,
        user_type: UserType,
        *,
        first_name: str | None = None,
        surname: str | None = None,
        status: AccountStatus = AccountStatus.ACTIVE,
    ) -> Account:
        """A stored account that can log in: the activation flow itself is flow 2."""
        account = Account(
            email=f"{uuid.uuid4().hex[:10]}@example.com",
            password_hash=PasswordService().hash(PASSWORD),
            password_changed_at=datetime.now(UTC),
            user_type=user_type,
            status=status,
            first_name=first_name,
            surname=surname,
        )
        with self.factory() as s:
            s.add(account)
            s.commit()
            s.refresh(account)
            s.expunge(account)
        return account

    def anonymous(self) -> Api:
        return Api(self.application)

    def signed_in(self, account: Account) -> Api:
        api = Api(self.application)
        response = api.login(account.email)
        assert response.status_code == 200, response.text
        return api

    # what the application hands to Celery ----------------------------------------------------

    def sent(self, task: str) -> list[tuple[Any, ...]]:
        """The arguments of every message for ``task`` sent so far, as handed to the broker."""
        return [tuple(message.body[0]) for name, message in self.messages.sent if name == task]

    def activation_token(self, account_id: uuid.UUID) -> str:
        """The raw token the activation e-mail would carry: opened as the worker opens it."""
        for sent_id, envelope in self.sent("workers.send_activation_email"):
            if sent_id == str(account_id):
                return decrypt(envelope)
        raise AssertionError("no activation e-mail was handed to Celery for the account")

    def retrieval_code(self, dataset_id: str) -> tuple[str, str]:
        """The (address, code) the erasure e-mail would carry for ``dataset_id``."""
        for address, code, sent_dataset in self.sent("workers.send_erasure_code_email"):
            if sent_dataset == dataset_id:
                return decrypt(address), decrypt(code)
        raise AssertionError("no erasure e-mail was handed to Celery for the dataset")

    # the database, read directly for assertions -----------------------------------------------

    @contextmanager
    def db(self) -> Iterator[Session]:
        with self.factory() as s:
            yield s

    def audit_actions(self, outcome: str = "SUCCESS") -> list[str]:
        with self.db() as s:
            rows = s.execute(select(AuditLog).order_by(AuditLog.timestamp)).scalars()
            return [r.action for r in rows if r.outcome.name == outcome]

    def audit_rows(self, action: str) -> list[AuditLog]:
        """The successful rows of ``action``, oldest first (actor, target type and id as stored)."""
        with self.db() as s:
            rows = s.execute(select(AuditLog).order_by(AuditLog.timestamp)).scalars().all()
            return [r for r in rows if r.action == action and r.outcome.name == "SUCCESS"]

    def drain(self) -> DrainResult:
        """One pass of the file deletion the lifespan loop runs after an erasure."""
        return drain_pending_deletions(self.store)

    def upload(self, api: Api, entry_id: str, name: str, content_type: str, data: bytes) -> Any:
        return api.post(
            f"/clinical-entries/{entry_id}/attachments",
            files={"file": (name, io.BytesIO(data), content_type)},
        )


@pytest.fixture
def stack(
    pg_engine: Engine,
    redis_url: str,
    monkeypatch: pytest.MonkeyPatch,
    celery_messages: Any,
) -> Iterator[Stack]:
    from app.api import deps  # noqa: PLC0415
    from app.core import config, object_storage  # noqa: PLC0415

    # The application builds its database engine and its Redis client from the settings
    monkeypatch.setattr("app.db.repositories.session.get_engine", lambda: pg_engine)
    monkeypatch.setenv("REDIS_URL", redis_url)
    config.get_settings.cache_clear()
    deps._redis_client.cache_clear()

    store = MemoryObjectStore()
    monkeypatch.setattr(object_storage, "ObjectStorageClient", lambda config=None: store)

    redis_client: redis.Redis = redis.Redis.from_url(redis_url)  # type: ignore[type-arg]
    redis_client.flushdb()
    maker = sessionmaker(bind=pg_engine)
    yield Stack(create_app(), maker, store, celery_messages, redis_client)

    redis_client.flushdb()
    redis_client.close()
    deps._redis_client.cache_clear()
    with pg_engine.begin() as conn:
        conn.execute(text("TRUNCATE " + ", ".join(_TABLES) + " CASCADE"))
