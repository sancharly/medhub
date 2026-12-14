"""Queue best-effort mail tasks once the request's transaction has committed (ADR-0028, PRB-113).

``get_db`` commits after the endpoint returns (ADR-0023), so a task queued by the endpoint's
service can reach a worker before the row it reads exists. ``enqueue_after_commit`` sends the task
from the session's ``after_commit`` event instead; a rollback drops it. A broker failure inside the
hook is logged with the identifier only and never turns a committed request into an error.

Not for the erasure code mail (queued before the commit on purpose, SR-024 AC 6).
"""

from __future__ import annotations

import logging
from typing import Any

from sqlalchemy import event
from sqlalchemy.orm import Session

logger = logging.getLogger(__name__)


def enqueue_after_commit(session: Session, task: Any, *args: object) -> None:
    """Call ``task.delay(*args)`` after ``session`` commits; send nothing if it rolls back.

    ``args[0]`` is the identifier (account or appointment id) named in the warning; no other
    argument is ever logged, nor the broker exception (its text can carry the connection URL).
    """
    pending = True

    # SQLAlchemy 2.0 fires both events for a savepoint too (released or rolled back): act only
    # when the outermost transaction ends, or a released savepoint would send before the commit
    # and a rolled-back one would drop the send.
    def _send(_session: Session) -> None:
        nonlocal pending
        if not pending or _session.in_nested_transaction():
            return
        pending = False
        try:
            task.delay(*args)
        except Exception:
            logger.warning("Failed to enqueue %s for %s; resend required", task.name, args[0])

    def _discard(_session: Session) -> None:
        nonlocal pending
        if not _session.in_nested_transaction():
            pending = False

    event.listen(session, "after_commit", _send)
    event.listen(session, "after_rollback", _discard)
