"""AuditLog repository — append-only (SR-023). No get/list/update/delete."""

from sqlalchemy.orm import Session

from app.db.models.audit import AuditLog
from app.db.repositories.session import get_independent_engine


class AuditRepository:
    """Append-only repository for audit logs.

    Intentionally does NOT inherit from Repository — enforces that only
    add() is available. No read, update, or delete paths (SR-023).
    """

    def __init__(self, session: Session) -> None:
        self._session = session

    def add(self, log: AuditLog) -> AuditLog:
        self._session.add(log)
        self._session.flush()
        return log

    def add_independent(self, log: AuditLog) -> AuditLog:
        """Persist ``log`` on its own short-lived session, committed at once (ADR-0016).

        The session uses the independent pool of the request's database, not the request pool,
        so the row is neither part of the request transaction nor lost when the request pool
        is exhausted. A failure to write raises.
        """
        with Session(bind=get_independent_engine(self._session.get_bind().engine)) as own:
            own.add(log)
            own.commit()
        return log
