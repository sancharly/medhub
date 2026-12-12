"""PendingObjectDeletion model — a storage key whose file is deleted after the commit (ADR-0027)."""

from datetime import datetime

from sqlalchemy import DateTime, func, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.models.base import Base, UUIDMixin


class PendingObjectDeletion(UUIDMixin, Base):
    __tablename__ = "pending_object_deletion"

    # Holds the patient id and the file name until the file is deleted (ADR-0027, Cost)
    storage_key: Mapped[str] = mapped_column(nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    # Failed deletes so far; the pass claims the fewest first, so a refused key goes to the back
    attempts: Mapped[int] = mapped_column(server_default=text("0"), nullable=False)
