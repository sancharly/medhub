"""TC-016.6 to TC-016.9 (real Redis, real PostgreSQL): failed sign-ins are limited per address.

SR-042 AC 6 and AC 7 (CR-012 D-23, PRB-134, TASK-274, RISK-005, RISK-007). Requests go through
``create_app()`` with the real ``get_db`` against a PostgreSQL container and the real Redis client
against a Redis container with a password (SR-041 AC 7), both started from the pinned images. The
proxy is trusted through ``TRUSTED_PROXIES``; the TestClient peer is the proxy and the originating
address is set per request with ``X-Forwarded-For``. Needs a Docker daemon.
"""

from __future__ import annotations

import secrets
import threading
import time
import uuid
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from unittest.mock import patch

import pytest
import redis
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, delete, select
from sqlalchemy.orm import Session, sessionmaker
from testcontainers.core.container import DockerContainer
from testcontainers.core.wait_strategies import LogMessageWaitStrategy
from testcontainers.postgres import PostgresContainer

import app.db.models  # noqa: F401 — register all models
from app.api.deps import get_redis
from app.audit.actions import AuditAction
from app.audit.service import AuditService
from app.auth.login_rate_limit import (
    LOGIN_FAILURE_LIMIT,
    LOGIN_FAILURE_WINDOW_SECONDS,
    LoginRateLimit,
)
from app.auth.password import PasswordService
from app.auth.session import SessionCapContentionError, SessionService
from app.core.config import get_settings
from app.db.models.account import Account, AccountStatus, UserType
from app.db.models.audit import AuditLog, AuditOutcome
from app.db.models.base import Base
from app.main import create_app
from postgres_image import POSTGRES_IMAGE
from redis_image import pinned_redis_image

PROXY = "10.0.0.2"
CLIENT_A = "203.0.113.7"
CLIENT_B = "198.51.100.20"
PASSWORD = "Correct-Horse-Battery-9!"
WRONG = "Wrong-Horse-Battery-9!"
LOGIN = "/api/v1/auth/login"


@pytest.fixture(scope="module")
def pg_engine():
    with PostgresContainer(POSTGRES_IMAGE) as container:
        engine = create_engine(container.get_connection_url())
        Base.metadata.create_all(engine)
        yield engine
        Base.metadata.drop_all(engine)
        engine.dispose()


@pytest.fixture(scope="module")
def real_redis() -> Iterator[redis.Redis]:  # type: ignore[type-arg]
    """The pinned Redis with a password, as the shipped stack runs it (TASK-272)."""
    password = secrets.token_hex(16)
    container = (
        DockerContainer(pinned_redis_image())
        .with_command(f"redis-server --requirepass {password}")
        .with_exposed_ports(6379)
        .waiting_for(LogMessageWaitStrategy("Ready to accept connections"))
    )
    with container:
        client: redis.Redis = redis.Redis(  # type: ignore[type-arg]
            host=container.get_container_host_ip(),
            port=int(container.get_exposed_port(6379)),
            password=password,
        )
        yield client
        client.close()


@pytest.fixture(scope="module")
def password_hash() -> str:
    return PasswordService().hash(PASSWORD)  # one Argon2id hash shared by every test account


@pytest.fixture
def factory(pg_engine, monkeypatch) -> Iterator[sessionmaker[Session]]:
    monkeypatch.setattr("app.db.repositories.session.get_engine", lambda: pg_engine)
    monkeypatch.setenv("TRUSTED_PROXIES", PROXY)
    get_settings.cache_clear()
    maker = sessionmaker(bind=pg_engine)
    yield maker
    get_settings.cache_clear()
    with maker() as s:
        s.execute(delete(AuditLog))
        s.execute(delete(Account))
        s.commit()


@pytest.fixture
def app_(factory, real_redis):
    real_redis.flushdb()
    application = create_app()
    application.dependency_overrides[get_redis] = lambda: real_redis
    return application


def _account(factory, password_hash: str, status: AccountStatus = AccountStatus.ACTIVE) -> Account:
    account = Account(
        email=f"{uuid.uuid4().hex}@example.com",
        password_hash=password_hash,
        password_changed_at=datetime.now(UTC),
        user_type=UserType.DOCTOR,
        status=status,
    )
    with factory() as s:
        s.add(account)
        s.commit()
        s.refresh(account)
        s.expunge(account)
    return account


def _post(app_, client_address: str, email: str, password: str = WRONG):
    with TestClient(app_, client=(PROXY, 5000), raise_server_exceptions=False) as c:
        return c.post(
            LOGIN,
            json={"email": email, "password": password},
            headers={"X-Forwarded-For": client_address},
        )


def _spray(app_, factory, password_hash: str, address: str, count: int) -> list[Account]:
    """``count`` wrong-password attempts from ``address``, each against a different account."""
    accounts = [_account(factory, password_hash) for _ in range(count)]
    for account in accounts:
        assert _post(app_, address, account.email).status_code == 401
    return accounts


def _audit_write_fails_for(action: str):
    """``AuditService.record`` raises for ``action`` only; other rows still work."""
    original = AuditService.record

    def record(self, *args, **kwargs):
        if kwargs.get("action") == action:
            raise RuntimeError("audit down")
        return original(self, *args, **kwargs)

    return patch.object(AuditService, "record", record)


def _audit_rows(factory, action: str) -> list[AuditLog]:
    with factory() as s:
        return list(s.execute(select(AuditLog).where(AuditLog.action == action)).scalars().all())


def _lockout_state(real_redis) -> dict[bytes, bytes | None]:
    return {k: real_redis.get(k) for k in real_redis.keys("lockout:*")}


class TestFailedSignInsAreLimitedPerAddress:
    """SR-042 AC 6 (TS-016 TC-016.6, TC-016.7)."""

    def test_the_21st_attempt_is_refused_before_any_hash_or_lockout_update(
        self, app_, factory, real_redis, password_hash
    ):
        accounts = _spray(app_, factory, password_hash, CLIENT_A, LOGIN_FAILURE_LIMIT)
        target = _account(factory, password_hash)
        lockout_before = _lockout_state(real_redis)

        with patch.object(PasswordService, "verify", autospec=True) as verify:
            resp = _post(app_, CLIENT_A, target.email, PASSWORD)  # a valid password

        assert resp.status_code == 429
        assert resp.headers["content-type"].startswith("application/problem+json")
        assert resp.json()["type"].endswith("/rate-limited")
        assert 1 <= int(resp.headers["Retry-After"]) <= LOGIN_FAILURE_WINDOW_SECONDS
        verify.assert_not_called()  # no password hash is computed
        assert _lockout_state(real_redis) == lockout_before
        assert len(accounts) == LOGIN_FAILURE_LIMIT

    def test_a_second_address_through_the_same_proxy_is_still_evaluated(
        self, app_, factory, real_redis, password_hash
    ):  # SR-042 AC 5
        _spray(app_, factory, password_hash, CLIENT_A, LOGIN_FAILURE_LIMIT)
        target = _account(factory, password_hash)
        assert _post(app_, CLIENT_A, target.email, PASSWORD).status_code == 429
        assert _post(app_, CLIENT_B, target.email, PASSWORD).status_code == 200

    def test_a_success_is_not_counted(self, app_, factory, real_redis, password_hash):
        _spray(app_, factory, password_hash, CLIENT_A, LOGIN_FAILURE_LIMIT - 1)
        good = _account(factory, password_hash)
        assert _post(app_, CLIENT_A, good.email, PASSWORD).status_code == 200
        assert int(real_redis.get(f"rate:login_failed:{CLIENT_A}")) == LOGIN_FAILURE_LIMIT - 1
        assert _post(app_, CLIENT_A, good.email).status_code == 401  # the 20th failure: evaluated
        assert _post(app_, CLIENT_A, good.email, PASSWORD).status_code == 429

    def test_unknown_locked_and_inactive_account_failures_all_count(
        self, app_, factory, real_redis, password_hash
    ):
        inactive = _account(factory, password_hash, AccountStatus.INACTIVE)
        locked = _account(factory, password_hash)
        real_redis.set(f"lockout:id:{locked.id}", 5)
        assert _post(app_, CLIENT_A, "nobody@example.com").status_code == 401
        assert _post(app_, CLIENT_A, inactive.email, PASSWORD).status_code == 401
        assert _post(app_, CLIENT_A, locked.email, PASSWORD).status_code == 401
        assert int(real_redis.get(f"rate:login_failed:{CLIENT_A}")) == 3

    def test_the_address_is_evaluated_again_after_the_window(
        self, app_, factory, real_redis, password_hash
    ):
        _spray(app_, factory, password_hash, CLIENT_A, LOGIN_FAILURE_LIMIT)
        target = _account(factory, password_hash)
        assert _post(app_, CLIENT_A, target.email, PASSWORD).status_code == 429
        assert real_redis.ttl(f"rate:login_failed:{CLIENT_A}") <= LOGIN_FAILURE_WINDOW_SECONDS
        real_redis.pexpire(f"rate:login_failed:{CLIENT_A}", 50)  # the window ends
        time.sleep(0.2)
        assert _post(app_, CLIENT_A, target.email, PASSWORD).status_code == 200

    def test_the_window_starts_at_the_first_failure_and_is_not_extended(
        self, app_, factory, real_redis, password_hash
    ):
        account = _account(factory, password_hash)
        assert _post(app_, CLIENT_A, account.email).status_code == 401
        real_redis.expire(f"rate:login_failed:{CLIENT_A}", 100)
        assert _post(app_, CLIENT_A, account.email).status_code == 401
        assert real_redis.ttl(f"rate:login_failed:{CLIENT_A}") <= 100  # a later failure: no reset

    def test_the_refusal_is_the_same_for_an_existing_a_locked_and_an_unknown_account(
        self, app_, factory, real_redis, password_hash
    ):
        _spray(app_, factory, password_hash, CLIENT_A, LOGIN_FAILURE_LIMIT)
        existing = _account(factory, password_hash)
        locked = _account(factory, password_hash)
        real_redis.set(f"lockout:id:{locked.id}", 5)
        replies = [
            _post(app_, CLIENT_A, email, PASSWORD)
            for email in (existing.email, locked.email, "nobody@example.com")
        ]
        assert [r.status_code for r in replies] == [429, 429, 429]
        assert len({r.text for r in replies}) == 1
        assert replies[0].json()["detail"] == (
            "Too many failed sign-in attempts from this network. Try again later."
        )

    def test_a_request_with_no_originating_address_is_refused_without_a_bucket(self, real_redis):
        real_redis.flushdb()
        limit = LoginRateLimit(real_redis, audit_svc=None)  # type: ignore[arg-type]
        from app.api.errors import RateLimitedError

        with pytest.raises(RateLimitedError):
            limit.reserve(None)
        assert real_redis.keys("rate:*") == []


class TestAttemptsInFlightCannotGetPastTheLimit:
    """SR-042 AC 6 under concurrency (TC-016.6): an attempt is counted before it is evaluated."""

    def test_after_19_failures_exactly_one_of_20_concurrent_attempts_is_evaluated(
        self, app_, factory, real_redis, password_hash
    ):
        _spray(app_, factory, password_hash, CLIENT_A, LOGIN_FAILURE_LIMIT - 1)
        targets = [_account(factory, password_hash) for _ in range(20)]
        barrier = threading.Barrier(len(targets))

        def attempt(account: Account) -> int:
            barrier.wait()
            return _post(app_, CLIENT_A, account.email).status_code

        with ThreadPoolExecutor(max_workers=len(targets)) as pool:
            codes = list(pool.map(attempt, targets))
        assert codes.count(401) == 1 and codes.count(429) == len(targets) - 1
        assert len(_audit_rows(factory, AuditAction.LOGIN_FAILURE)) == LOGIN_FAILURE_LIMIT
        assert len(_audit_rows(factory, AuditAction.LOGIN_RATE_LIMITED)) == 1

    def test_a_request_that_fails_with_a_server_error_is_still_counted(
        self, app_, factory, real_redis, password_hash
    ):
        account = _account(factory, password_hash)
        with _audit_write_fails_for(AuditAction.LOGIN_FAILURE):
            assert _post(app_, CLIENT_A, account.email).status_code == 500
        assert int(real_redis.get(f"rate:login_failed:{CLIENT_A}")) == 1

    def test_a_busy_session_cap_is_not_counted(self, app_, factory, real_redis, password_hash):
        account = _account(factory, password_hash)
        with patch.object(
            SessionService, "create_session", side_effect=SessionCapContentionError("busy")
        ):
            assert _post(app_, CLIENT_A, account.email, PASSWORD).status_code == 503
        assert int(real_redis.get(f"rate:login_failed:{CLIENT_A}") or 0) == 0

    def test_a_success_after_the_window_ended_leaves_no_stray_counter(
        self, real_redis, password_hash
    ):
        real_redis.flushdb()
        limit = LoginRateLimit(real_redis, audit_svc=None)  # type: ignore[arg-type]
        limit.reserve(CLIENT_A)
        real_redis.delete(f"rate:login_failed:{CLIENT_A}")  # the window ends while it is evaluated
        limit.release(CLIENT_A)
        assert real_redis.keys("rate:*") == []


class TestTheRefusalIsAuditedOncePerAddressAndWindow:
    """SR-042 AC 7 (TS-016 TC-016.8, TC-016.9)."""

    def test_first_refusal_writes_one_row_and_later_ones_none(
        self, app_, factory, real_redis, password_hash
    ):
        _spray(app_, factory, password_hash, CLIENT_A, LOGIN_FAILURE_LIMIT)
        target = _account(factory, password_hash)
        failures_before = len(_audit_rows(factory, AuditAction.LOGIN_FAILURE))
        assert _audit_rows(factory, AuditAction.LOGIN_RATE_LIMITED) == []

        assert _post(app_, CLIENT_A, target.email, PASSWORD).status_code == 429
        rows = _audit_rows(factory, AuditAction.LOGIN_RATE_LIMITED)
        assert len(rows) == 1
        assert rows[0].outcome is AuditOutcome.FAILURE
        assert rows[0].ip == CLIENT_A
        assert rows[0].actor_id is None
        assert rows[0].target_type is None and rows[0].target_id is None

        for _ in range(50):
            assert _post(app_, CLIENT_A, target.email, PASSWORD).status_code == 429
        assert len(_audit_rows(factory, AuditAction.LOGIN_RATE_LIMITED)) == 1
        # refused attempts leave no LOGIN_FAILURE row either: they are not evaluated
        assert len(_audit_rows(factory, AuditAction.LOGIN_FAILURE)) == failures_before

    def test_evaluated_failures_keep_their_login_failure_and_lockout_rows(
        self, app_, factory, real_redis, password_hash
    ):
        victim = _account(factory, password_hash)
        for _ in range(5):
            assert _post(app_, CLIENT_A, victim.email).status_code == 401
        assert len(_audit_rows(factory, AuditAction.LOGIN_FAILURE)) == 5
        assert len(_audit_rows(factory, AuditAction.ACCOUNT_LOCKOUT)) == 1

    def test_the_audit_row_is_per_address_and_a_new_window_writes_a_new_row(
        self, app_, factory, real_redis, password_hash
    ):
        for address in (CLIENT_A, CLIENT_B):
            _spray(app_, factory, password_hash, address, LOGIN_FAILURE_LIMIT)
            assert _post(app_, address, "nobody@example.com").status_code == 429
        assert sorted(r.ip for r in _audit_rows(factory, AuditAction.LOGIN_RATE_LIMITED)) == sorted(
            [CLIENT_A, CLIENT_B]
        )
        for key in (f"rate:login_failed:{CLIENT_A}", f"rate:login_refused:{CLIENT_A}"):
            real_redis.delete(key)  # the window ends
        _spray(app_, factory, password_hash, CLIENT_A, LOGIN_FAILURE_LIMIT)
        assert _post(app_, CLIENT_A, "nobody@example.com").status_code == 429
        assert len(_audit_rows(factory, AuditAction.LOGIN_RATE_LIMITED)) == 3

    def test_a_refusal_whose_audit_write_fails_is_retried_by_the_next_refusal(
        self, app_, factory, real_redis, password_hash
    ):
        _spray(app_, factory, password_hash, CLIENT_A, LOGIN_FAILURE_LIMIT)
        with _audit_write_fails_for(AuditAction.LOGIN_RATE_LIMITED):
            assert _post(app_, CLIENT_A, "nobody@example.com").status_code == 500
        assert real_redis.exists(f"rate:login_refused:{CLIENT_A}") == 0  # the mark was taken back
        assert _audit_rows(factory, AuditAction.LOGIN_RATE_LIMITED) == []
        assert _post(app_, CLIENT_A, "nobody@example.com").status_code == 429
        assert len(_audit_rows(factory, AuditAction.LOGIN_RATE_LIMITED)) == 1

    def test_the_refusal_mark_expires_with_the_counter(
        self, app_, factory, real_redis, password_hash
    ):
        _spray(app_, factory, password_hash, CLIENT_A, LOGIN_FAILURE_LIMIT)
        assert _post(app_, CLIENT_A, "nobody@example.com").status_code == 429
        counter_ttl = real_redis.ttl(f"rate:login_failed:{CLIENT_A}")
        mark_ttl = real_redis.ttl(f"rate:login_refused:{CLIENT_A}")
        assert 0 < mark_ttl <= counter_ttl + 1
