"""LoginRateLimit — failed sign-in attempts limited per originating client address (SR-042).

Redis key ``rate:login_failed:<address>`` counts sign-in attempts in a fixed window that starts at
the address's first attempt. An attempt is counted *before* it is evaluated (the password hash is
slow, so counting afterwards would let every attempt in flight through) and the count is taken
back with ``release`` when the attempt succeeds, so what stays is the failures. Once
``LOGIN_FAILURE_LIMIT`` attempts are counted, every further attempt from that address is refused
before the account is looked up, a password is hashed or the per-account lockout is touched. A
refused attempt is counted too, which does not extend the window. The first refusal of an address
in a window writes one ``LOGIN_RATE_LIMITED`` audit row (SR-042 AC 7):
``rate:login_refused:<address>`` is set with ``NX`` for the rest of the window and decides whether
to write (CR-012 D-23, PRB-134).
"""

from __future__ import annotations

import redis as redis_lib

from app.api.errors import RateLimitedError
from app.audit.actions import AuditAction
from app.audit.service import AuditService
from app.core.rate_limit import count_attempt
from app.db.models.audit import AuditOutcome

LOGIN_FAILURE_LIMIT = 20
LOGIN_FAILURE_WINDOW_SECONDS = 900

_REFUSED_MESSAGE = "Too many failed sign-in attempts from this network. Try again later."


def _failed_key(address: str) -> str:
    return f"rate:login_failed:{address}"


def _refused_key(address: str) -> str:
    return f"rate:login_refused:{address}"


class LoginRateLimit:
    def __init__(self, redis_client: redis_lib.Redis, audit_svc: AuditService) -> None:
        self._redis = redis_client
        self._audit_svc = audit_svc

    def reserve(self, address: str | None) -> None:
        """Count this attempt for ``address``; raise ``RateLimitedError`` past the limit."""
        if address is None:  # no peer at all: refuse rather than share a bucket
            raise RateLimitedError(_REFUSED_MESSAGE)
        key = _failed_key(address)
        if count_attempt(self._redis, key, LOGIN_FAILURE_WINDOW_SECONDS) <= LOGIN_FAILURE_LIMIT:
            return
        retry_after = max(int(self._redis.ttl(key)), 1)
        # The first refusal of the window sets the mark and writes the row; later ones find it.
        mark = _refused_key(address)
        if self._redis.set(mark, 1, nx=True, ex=retry_after):
            try:
                self._audit_svc.record(
                    actor=None,
                    action=AuditAction.LOGIN_RATE_LIMITED,
                    target_type=None,
                    target_id=None,
                    outcome=AuditOutcome.FAILURE,
                    ip=address,
                )
            except Exception:
                self._redis.delete(mark)  # no row was written: the next refusal tries again
                raise
        raise RateLimitedError(_REFUSED_MESSAGE, retry_after=retry_after)

    def release(self, address: str | None) -> None:
        """Take back the count of an attempt that was not a failure (a success)."""
        if address is None:
            return
        key = _failed_key(address)
        pipe = self._redis.pipeline(transaction=True)
        pipe.decr(key)
        if int(pipe.execute()[0]) <= 0:  # nothing left, or the window had ended: no stray key
            self._redis.delete(key)
