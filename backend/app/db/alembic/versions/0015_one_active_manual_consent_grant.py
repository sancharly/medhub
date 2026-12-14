"""One active manual consent grant per patient and doctor (PRB-118, TASK-263).

Adds the partial unique index ``uq_consent_grant_active_manual`` on ``consent_grant(patient_id,
doctor_id) WHERE active AND source_type = 'MANUAL'``, so granting the same doctor twice cannot leave
two rows that one revoke does not end.

Rows already there: before the index is built, every active MANUAL grant of a pair beyond the
oldest one (``created_at``, then ``id``) is deactivated and gets ``revoked_at`` = now. The doctor's
access does not change, because the oldest grant of the pair stays active; no grant is deleted and
no audit row is written (the audit log records actions of people, and none was taken).

The upgrade first takes ``LOCK TABLE consent_grant IN SHARE MODE``, held until the transaction
ends, so no duplicate can be inserted between the deduplication and the index build. Plain
``CREATE UNIQUE INDEX`` as 0011 and 0012 also takes a SHARE lock: writes to ``consent_grant`` wait.
Deployment is a single host with a maintenance window. Apply it to an existing database only
with the operator's go-ahead.

downgrade drops the index; the deactivated duplicates stay deactivated.

Revision ID: 0015
Revises: 0014
Create Date: 2026-12-14
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0015"
down_revision = "0014"
branch_labels = None
depends_on = None

_DEDUPLICATE = """
UPDATE consent_grant SET active = false, revoked_at = now()
WHERE id IN (
    SELECT id FROM (
        SELECT id, row_number() OVER (
            PARTITION BY patient_id, doctor_id ORDER BY created_at, id
        ) AS position
        FROM consent_grant
        WHERE active AND source_type = 'MANUAL'
    ) AS ranked
    WHERE position > 1
)
"""


def upgrade() -> None:
    # SHARE blocks writes until the transaction ends, so no duplicate can be inserted between the
    # deduplication and the index build (a running old backend would otherwise make the build fail)
    op.execute(sa.text("LOCK TABLE consent_grant IN SHARE MODE"))
    op.execute(sa.text(_DEDUPLICATE))
    op.create_index(
        "uq_consent_grant_active_manual",
        "consent_grant",
        ["patient_id", "doctor_id"],
        unique=True,
        postgresql_where=sa.text("active AND source_type = 'MANUAL'"),
    )


def downgrade() -> None:
    op.drop_index("uq_consent_grant_active_manual", table_name="consent_grant")
