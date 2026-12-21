"""Fixed-window attempt counting in Redis, shared by the per-address limits (SR-042).

Used by the anonymized-data retrieval limit (AC 4) and the failed sign-in limit (AC 6). Each
caller keeps its own key and numbers.
"""

from __future__ import annotations

import redis as redis_lib


def count_attempt(r: redis_lib.Redis, key: str, window_seconds: int) -> int:
    """Count one attempt on ``key`` and return the count in the current window.

    One MULTI/EXEC: the increment is atomic, and NX starts the window only when the key has no
    expiry yet, so later attempts never extend it.
    """
    pipe = r.pipeline(transaction=True)
    pipe.incr(key)
    pipe.expire(key, window_seconds, nx=True)
    return int(pipe.execute()[0])
