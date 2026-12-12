"""Delete the files of erased patients from the pending table (SR-024 AC 9, ADR-0027, TASK-253).

The erasure records every storage key in ``pending_object_deletion`` in its own transaction
(TASK-116). This module runs after that commit, in the backend process, in one place only:
``run_drain_loop``, a task the lifespan starts (a pass at start-up, one every
``DRAIN_INTERVAL_SECONDS`` and one whenever ``request_drain`` wakes it). ``DELETE /accounts/{id}``
only calls ``request_drain`` after its response, so a request thread never holds a store call, a
database connection or a row lock, and a process runs one pass at a time. Only committed rows are
visible to a pass, so a rolled-back erasure deletes nothing. The worker never does this: SR-040
AC 3 keeps it off the object-store network.

Each row is claimed ``FOR UPDATE SKIP LOCKED``, its file is deleted, and the row is removed in the
same transaction, so two processes (every gunicorn worker runs the loop) delete each object once
and a crash between the two steps only repeats a delete that the store accepts (a missing object
counts as deleted). A failed delete adds one to the row's ``attempts`` and the claim takes the
fewest attempts first, so a key the store keeps refusing goes to the back and cannot hold back the
files of other patients. The deletion client has short timeouts and few retries
(``_default_store``), so a store that hangs holds a pass for seconds, not minutes.

Connections: a pass uses the independent pool (ADR-0016), not the request pool, which is sized to
the API's thread limit (ADR-0022); it holds one connection at a time. The blocking work runs
through ``asyncio.to_thread``, which uses the event loop's own executor and not the thread limiter
that runs the requests.

Logs carry the pending row's id and counts, never the storage key (patient id and file name) and
never exception text, which can carry the store's URL and so the key: the class name only.
"""

from __future__ import annotations

import asyncio
import logging
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from typing import Protocol

from sqlalchemy import select, update

from app.db.models.pending_object_deletion import PendingObjectDeletion
from app.db.repositories import session as db_session

logger = logging.getLogger(__name__)

DRAIN_INTERVAL_SECONDS = 600.0
# After this many failed rows in a row the pass ends: the store is down, retrying more rows now
# only logs more failures. The failed rows have a higher ``attempts``, so the next pass starts
# with the files that have not failed.
MAX_CONSECUTIVE_FAILURES = 3
_STOP_GRACE_SECONDS = 10.0
# The deletion client's bounds (seconds, retries after the first call): botocore's defaults are
# 60 s and four retries, so a blackholed store holds a call for minutes; these hold it for 20 s
_CONNECT_TIMEOUT = 5
_READ_TIMEOUT = 10
_RETRIES = 1

# Set by the running loop, read by ``request_drain`` from any thread
_wake: tuple[asyncio.AbstractEventLoop, asyncio.Event] | None = None


class _Store(Protocol):
    def delete_object_or_raise(self, key: str) -> None: ...


@dataclass(frozen=True)
class DrainResult:
    deleted: int
    failed: int


def _default_store() -> _Store:
    from botocore.config import Config  # noqa: PLC0415

    from app.core.object_storage import ObjectStorageClient  # noqa: PLC0415

    return ObjectStorageClient(
        config=Config(
            connect_timeout=_CONNECT_TIMEOUT,
            read_timeout=_READ_TIMEOUT,
            retries={"max_attempts": _RETRIES, "mode": "standard"},
        )
    )


def drain_pending_deletions(
    store: _Store | None = None, should_stop: Callable[[], bool] = lambda: False
) -> DrainResult:
    """Delete the files of the pending rows once each; never raises.

    ``should_stop`` is checked between rows, so a shutdown waits for at most one delete.
    """
    deleted = failed = consecutive = 0
    # At most MAX_CONSECUTIVE_FAILURES: a row that failed is not tried again in this pass
    attempted: list[uuid.UUID] = []
    try:
        store = store if store is not None else _default_store()
        factory = db_session.get_session_factory(
            db_session.get_independent_engine(db_session.get_engine())
        )
        while not should_stop():
            with factory() as db:
                row = db.execute(
                    select(PendingObjectDeletion)
                    .where(PendingObjectDeletion.id.not_in(attempted))
                    .order_by(PendingObjectDeletion.attempts, PendingObjectDeletion.created_at)
                    .limit(1)
                    .with_for_update(skip_locked=True)
                ).scalar_one_or_none()
                if row is None:
                    break
                row_id = row.id
                try:
                    store.delete_object_or_raise(row.storage_key)
                except Exception as exc:
                    attempted.append(row_id)
                    failed += 1
                    consecutive += 1
                    logger.warning(
                        "Deleting the file of pending deletion %s failed (%s)",
                        row_id,
                        type(exc).__name__,
                    )
                    # The row goes to the back of the claim order (still locked: no one else
                    # counts the same failure)
                    db.execute(
                        update(PendingObjectDeletion)
                        .where(PendingObjectDeletion.id == row_id)
                        .values(attempts=PendingObjectDeletion.attempts + 1)
                    )
                    db.commit()
                    if consecutive >= MAX_CONSECUTIVE_FAILURES:
                        break
                    continue
                db.delete(row)
                db.commit()
                deleted += 1
                consecutive = 0
    except Exception as exc:
        logger.error("Deleting the files of erased patients stopped: %s", type(exc).__name__)
    if deleted or failed:
        logger.info("Pending file deletions: %d deleted, %d failed", deleted, failed)
    return DrainResult(deleted=deleted, failed=failed)


def request_drain() -> None:
    """Wake the loop of this process for a pass now; does nothing when no loop is running.

    Callable from any thread and never blocks: the pass itself runs in the loop's task.
    """
    target = _wake
    if target is not None:
        loop, event = target
        loop.call_soon_threadsafe(event.set)


async def run_drain_loop(
    stop: asyncio.Event, interval: float = DRAIN_INTERVAL_SECONDS, store: _Store | None = None
) -> None:
    """Drain at once, then every ``interval`` seconds or when woken, until ``stop`` is set.

    Nothing the store or the database does ends the loop; only ``stop`` and cancellation do.
    """
    global _wake
    wake = asyncio.Event()
    _wake = (asyncio.get_running_loop(), wake)
    try:
        while not stop.is_set():
            try:
                await asyncio.to_thread(drain_pending_deletions, store, stop.is_set)
            except Exception as exc:  # the pass does not raise; a thread failure might
                logger.error("The file deletion pass failed: %s", type(exc).__name__)
            try:
                await asyncio.wait_for(wake.wait(), timeout=interval)
            except TimeoutError:
                pass
            wake.clear()
    finally:
        _wake = None


async def stop_drain_loop(stop: asyncio.Event, task: asyncio.Task[None]) -> None:
    """Ask the loop to stop and wait for it; cancel it if a delete outlasts the grace period."""
    stop.set()
    if _wake is not None:
        _wake[1].set()
    try:
        await asyncio.wait_for(task, timeout=_STOP_GRACE_SECONDS)
    except (TimeoutError, asyncio.CancelledError):
        task.cancel()
