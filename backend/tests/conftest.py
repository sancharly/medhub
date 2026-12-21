"""Root test conftest.

Two responsibilities:
1. Prevent pydantic-settings from loading the local .env file (gitignored, only for dev).
2. Provide baseline env vars so unit tests that instantiate services don't need to
   set up the full environment themselves.  Individual tests may override specific vars
   via additional monkeypatch.setenv calls.
3. Clear the get_settings() LRU cache before/after each test so monkeypatched env vars
   are always picked up fresh.
"""

import json
from typing import Any

import pytest

_BASELINE_ENV = {
    "DATABASE_URL": "postgresql://user:db-pw-8f3k2xq7@localhost:5432/medhub",
    "REDIS_URL": "redis://:redis-pw-8f3k2xq7-0123456789abcdef@localhost:6379/0",
    "OBJECT_STORE_ENDPOINT": "http://localhost:9000",
    "OBJECT_STORE_ACCESS_KEY": "test-access-key",
    "OBJECT_STORE_SECRET_KEY": "test-secret-key-24-chars-xx",
    "OBJECT_STORE_BUCKET": "medhub",
    "SMTP_HOST": "localhost",
    "SMTP_USER": "test@example.com",
    "SMTP_PASSWORD": "testpassword",
    "AT_REST_ENCRYPTION_KEY": "dGVzdGtleXRlc3RrZXl0ZXN0a2V5dGVzdGtleTEyMzQ=",
    "AT_REST_ENCRYPTION_KEY_ID": "test",
    "CLINIC_TIME_ZONE": "Europe/Madrid",
}


@pytest.fixture(autouse=True)
def _test_settings_env(monkeypatch: pytest.MonkeyPatch) -> None:
    """Patch out .env file loading and provide baseline env vars for all tests."""
    from app.core.config import Settings, get_settings

    # Prevent the local .env file from being loaded
    monkeypatch.setitem(Settings.model_config, "env_file", None)

    # Provide required fields so services can call get_settings() without errors
    for key, value in _BASELINE_ENV.items():
        monkeypatch.setenv(key, value)

    # Clear the LRU cache so monkeypatched vars are picked up
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


@pytest.fixture(autouse=True)
def _restore_default_celery_app():
    """The API lifespan makes the configured Celery app the process default (PRB-071). A test that
    runs the lifespan must not leave it as the default for later tests, which would then dispatch
    ``.delay()`` calls to a broker that is not there."""
    from celery import _state

    saved = _state.default_app
    yield
    _state.default_app = saved


@pytest.fixture(autouse=True)
def _dispose_independent_audit_engines():
    """Independent audit writes cache one pool per database URL (ADR-0016): close them after each
    test so a stopped test container leaves no pool behind."""
    yield
    from app.db.repositories.session import dispose_independent_engines

    dispose_independent_engines()


class CeleryMessages:
    """What a call site hands to Celery: each task message ``.delay()`` builds."""

    def __init__(self) -> None:
        self.sent: list[tuple[str, Any]] = []

    def text(self) -> str:
        """Everything a broker or a log could show of the messages: headers (``argsrepr`` and
        ``kwargsrepr``), properties, the body arguments and the message objects' own repr."""
        parts = []
        for name, message in self.sent:
            parts.append(name)
            parts.append(json.dumps([message.headers, message.properties], default=repr))
            parts.append(json.dumps(message.body, default=repr))
            parts.append(repr(message))
        return "\n".join(parts)


@pytest.fixture
def celery_messages(monkeypatch: pytest.MonkeyPatch) -> CeleryMessages:
    """Run ``.delay()`` through the real Celery message building with no broker: the configured
    app is the current and default app and only its last step (``send_task_message``) is replaced.
    """
    from celery import _state

    from app.workers.celery_app import celery_app

    messages = CeleryMessages()

    def _capture(_producer: object, name: str, message: Any, **_options: object) -> None:
        messages.sent.append((name, message))

    monkeypatch.setattr(celery_app.amqp, "send_task_message", _capture)
    saved = getattr(_state._tls, "current_app", None)
    celery_app.set_current()
    celery_app.set_default()
    yield messages
    _state._tls.current_app = saved
