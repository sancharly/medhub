"""Failed attempts per pending file deletion (TASK-253, QA M-1).

Adds ``pending_object_deletion.attempts`` (integer, not null, default 0). The deletion pass claims
rows by ascending ``attempts`` then ``created_at`` and adds one to a row whose delete failed, so a
key the store keeps refusing goes to the back and cannot starve the files of other patients. The
new column's privileges for the runtime role come from ``app.db.roles`` on the next ``db-migrate``
run (ADR-0017); the column default fills the rows already there.

downgrade drops the column and so forgets the counts; the pending keys themselves are kept.

Revision ID: 0014
Revises: 0013
Create Date: 2026-12-12
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0014"
down_revision = "0013"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "pending_object_deletion",
        sa.Column("attempts", sa.Integer(), server_default=sa.text("0"), nullable=False),
    )


def downgrade() -> None:
    op.drop_column("pending_object_deletion", "attempts")
