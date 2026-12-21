"""Index the activation token hash (PRB-130, TASK-273).

Adds the partial index ``ix_account_activation_token_hash`` on ``account (activation_token_hash)
WHERE activation_token_hash IS NOT NULL``, so ``GET /activation/{token}`` finds the account that
holds a token with one indexed lookup instead of reading the whole table (SR-026 AC 6). Not unique:
a SHA-256 of a random token does not collide, and a unique constraint would add a failure path to
token issue.

Plain ``CREATE INDEX`` as 0011 and 0012 takes a SHARE lock: writes to ``account`` wait while it
builds. Deployment is a single host with a maintenance window. Apply it to an existing database
only with the operator's go-ahead. No row changes.

Revision ID: 0016
Revises: 0015
Create Date: 2026-12-21
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0016"
down_revision = "0015"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_index(
        "ix_account_activation_token_hash",
        "account",
        ["activation_token_hash"],
        postgresql_where=sa.text("activation_token_hash IS NOT NULL"),
    )


def downgrade() -> None:
    op.drop_index("ix_account_activation_token_hash", table_name="account")
