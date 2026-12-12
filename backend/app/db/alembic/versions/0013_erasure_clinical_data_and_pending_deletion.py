"""Clinical data of an erased patient and the files waiting for deletion (SR-024 AC 7 to AC 9).

Adds ``anonymized_dataset.clinical_entries`` (nullable ``EncryptedString``: the entries' text and
months as JSON, SR-022 AC 2) and the table ``pending_object_deletion`` (storage keys whose files
are deleted after the erasure commits, ADR-0027, TASK-116). The new table's privileges for the
runtime role come from ``app.db.roles`` on the next ``db-migrate`` run (ADR-0017), as for every
table; no migration names that role.

downgrade drops both. Dropping the column discards the stored clinical text of datasets already
created: after a rollback a retrieval returns no clinical entries, so roll back only before
patients were erased.

Revision ID: 0013
Revises: 0012
Create Date: 2026-12-11
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0013"
down_revision = "0012"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("anonymized_dataset", sa.Column("clinical_entries", sa.String(), nullable=True))
    op.create_table(
        "pending_object_deletion",
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("storage_key", sa.String(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("id"),
    )


def downgrade() -> None:
    op.drop_table("pending_object_deletion")
    op.drop_column("anonymized_dataset", "clinical_entries")
