"""TASK-272, SR-041 AC 7, TS-015: the session store refuses every command without the password.

Runs against the pinned Redis image started with a password (``redis_url`` in conftest). The
application's own client, built from ``REDIS_URL``, signs in and resolves a session; a client with
no password is refused with ``NOAUTH`` for a read and a write, so a process that reaches the port
cannot create a session. The started stack repeats the probe from the other containers
(infra/smoke-test.sh).
"""

from __future__ import annotations

import socket
from urllib.parse import urlsplit

import pytest
import redis

from app.db.models.account import UserType

from .conftest import Stack


def _client(redis_url: str, password: str | None) -> redis.Redis:  # type: ignore[type-arg]
    parts = urlsplit(redis_url)
    auth = f":{password}@" if password else ""
    return redis.Redis.from_url(f"redis://{auth}{parts.hostname}:{parts.port}/0")


def test_commands_without_the_password_are_refused_with_noauth(
    stack: Stack, redis_url: str
) -> None:
    """Raw protocol, so the server's own error code is what is checked, not a client's message."""
    parts = urlsplit(redis_url)
    for command in (
        b"*1\r\n$4\r\nPING\r\n",
        b"*3\r\n$3\r\nSET\r\n$13\r\nsession:probe\r\n$6\r\nforged\r\n",
        b"*2\r\n$3\r\nGET\r\n$13\r\nsession:probe\r\n",
    ):
        with socket.create_connection((parts.hostname, parts.port), timeout=5) as sock:
            sock.sendall(command)
            assert sock.recv(200).startswith(b"-NOAUTH")
    anonymous = _client(redis_url, None)
    with pytest.raises(redis.AuthenticationError):
        anonymous.set("session:probe", b"forged")
    anonymous.close()
    assert stack.redis.exists("session:probe") == 0


def test_a_wrong_password_is_refused(redis_url: str) -> None:
    wrong = _client(redis_url, "not-the-password")
    with pytest.raises(redis.AuthenticationError):
        wrong.ping()
    wrong.close()


def test_the_application_signs_in_and_resolves_a_session_through_the_authenticated_client(
    stack: Stack,
) -> None:
    api = stack.signed_in(stack.seed(UserType.DOCTOR))
    assert api.get("/me").status_code == 200
    assert stack.redis.keys("session:*"), "the session record is in the authenticated store"
