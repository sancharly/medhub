"""TASK-032: Account activation tests."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from unittest.mock import MagicMock

import pytest
from sqlalchemy.orm import Session

from app.api.errors import AuthorizationError, UnauthenticatedError
from app.auth.password import PasswordService
from app.authz.service import AuthorizationService
from app.db.crypto import decrypt
from app.db.models.account import Account, AccountStatus, UserType
from app.identity.activation import ActivationService, issue_activation_token


def _make_inactive_account() -> Account:
    acct = Account(
        id=uuid.uuid4(),
        email="user@example.com",
        user_type=UserType.PATIENT,
        status=AccountStatus.INACTIVE,
    )
    return acct


def _build_svc(account: Account | None) -> ActivationService:
    mock_repo = MagicMock()
    mock_repo.get_by_id.return_value = account
    mock_repo.session = Session()  # real: the mail is queued from its commit (PRB-113)
    pw_svc = PasswordService()
    mock_audit = MagicMock()
    return ActivationService(
        mock_repo, pw_svc, mock_audit, AuthorizationService(MagicMock(), MagicMock())
    )


VALID_PW = "Str0ng!Pass#99"


def test_issue_activation_token_stores_hash() -> None:
    acct = _make_inactive_account()
    raw = issue_activation_token(acct)
    assert acct.activation_token_hash is not None
    assert raw not in acct.activation_token_hash  # hash ≠ raw token
    assert acct.activation_token_expires_at is not None


def test_issue_activation_token_expires_in_72h() -> None:
    acct = _make_inactive_account()
    before = datetime.now(UTC)
    issue_activation_token(acct)
    assert acct.activation_token_expires_at > before + timedelta(hours=71)
    assert acct.activation_token_expires_at < before + timedelta(hours=73)


def test_activate_sets_active_and_clears_token() -> None:
    acct = _make_inactive_account()
    raw = issue_activation_token(acct)
    svc = _build_svc(acct)

    result = svc.activate(acct.id, raw, VALID_PW)

    assert result.status == AccountStatus.ACTIVE
    assert result.activation_token_hash is None
    assert result.activation_token_expires_at is None


def test_activate_stores_hashed_password() -> None:
    acct = _make_inactive_account()
    raw = issue_activation_token(acct)
    svc = _build_svc(acct)

    result = svc.activate(acct.id, raw, VALID_PW)
    assert result.password_hash is not None
    assert result.password_hash.startswith("$argon2id$")


def test_activate_wrong_token_raises() -> None:
    acct = _make_inactive_account()
    issue_activation_token(acct)
    svc = _build_svc(acct)
    with pytest.raises(UnauthenticatedError):
        svc.activate(acct.id, "wrong-token", VALID_PW)


def test_activate_expired_token_raises() -> None:
    acct = _make_inactive_account()
    raw = issue_activation_token(acct)
    # Expire the token
    acct.activation_token_expires_at = datetime.now(UTC) - timedelta(seconds=1)
    svc = _build_svc(acct)
    with pytest.raises(UnauthenticatedError):
        svc.activate(acct.id, raw, VALID_PW)


def test_activate_already_active_account_raises() -> None:
    acct = _make_inactive_account()
    acct.status = AccountStatus.ACTIVE
    raw = issue_activation_token(acct)
    svc = _build_svc(acct)
    with pytest.raises(UnauthenticatedError):
        svc.activate(acct.id, raw, VALID_PW)


def test_activate_audits_event() -> None:
    acct = _make_inactive_account()
    raw = issue_activation_token(acct)
    mock_repo = MagicMock()
    mock_repo.get_by_id.return_value = acct
    mock_audit = MagicMock()
    svc = ActivationService(
        mock_repo, PasswordService(), mock_audit, AuthorizationService(MagicMock(), MagicMock())
    )

    svc.activate(acct.id, raw, VALID_PW)
    mock_audit.record.assert_called_once()
    assert "ACCOUNT_ACTIVATED" in str(mock_audit.record.call_args)


def test_activate_wrong_token_audits_failure() -> None:
    """SR-033.9: invalid token records ACTIVATION_FAILED audit event."""
    acct = _make_inactive_account()
    issue_activation_token(acct)
    mock_repo = MagicMock()
    mock_repo.get_by_id.return_value = acct
    mock_audit = MagicMock()
    svc = ActivationService(
        mock_repo, PasswordService(), mock_audit, AuthorizationService(MagicMock(), MagicMock())
    )

    with pytest.raises(UnauthenticatedError):
        svc.activate(acct.id, "wrong-token", VALID_PW)

    mock_audit.record.assert_called_once()
    call_kwargs = mock_audit.record.call_args.kwargs
    assert call_kwargs["action"] == "ACTIVATION_FAILED"
    assert call_kwargs["actor"] is None
    assert call_kwargs["target_id"] == str(acct.id)


def test_activate_expired_token_audits_failure() -> None:
    """SR-033.9: expired token records ACTIVATION_FAILED audit event."""
    acct = _make_inactive_account()
    raw = issue_activation_token(acct)
    acct.activation_token_expires_at = datetime.now(UTC) - timedelta(seconds=1)
    mock_repo = MagicMock()
    mock_repo.get_by_id.return_value = acct
    mock_audit = MagicMock()
    svc = ActivationService(
        mock_repo, PasswordService(), mock_audit, AuthorizationService(MagicMock(), MagicMock())
    )

    with pytest.raises(UnauthenticatedError):
        svc.activate(acct.id, raw, VALID_PW)

    mock_audit.record.assert_called_once()
    call_kwargs = mock_audit.record.call_args.kwargs
    assert call_kwargs["action"] == "ACTIVATION_FAILED"
    assert call_kwargs["actor"] is None
    assert call_kwargs["target_id"] == str(acct.id)


def test_resend_activation_admin_only() -> None:
    acct = _make_inactive_account()
    actor = Account(
        id=uuid.uuid4(),
        email="patient@example.com",
        user_type=UserType.PATIENT,
        status=AccountStatus.ACTIVE,
    )
    svc = _build_svc(acct)
    with pytest.raises(AuthorizationError):
        svc.resend_activation(actor, acct.id)


def test_resend_activation_enqueues_email() -> None:
    """SR-033.7: resend_activation enqueues a new activation email."""
    from unittest.mock import patch

    acct = _make_inactive_account()
    actor = Account(
        id=uuid.uuid4(),
        email="admin@example.com",
        user_type=UserType.ADMIN,
        status=AccountStatus.ACTIVE,
    )
    svc = _build_svc(acct)

    with patch("app.workers.email_tasks.send_activation_email") as mock_task:
        svc.resend_activation(actor, acct.id)
        mock_task.delay.assert_not_called()  # PRB-113: nothing before the commit
        svc._repo.session.commit()
        mock_task.delay.assert_called_once()
        account_id_arg, token_arg = mock_task.delay.call_args.args
        assert account_id_arg == str(acct.id)
        assert decrypt(token_arg)  # an envelope of a non-empty token (PRB-074)


def test_password_policy_error_is_400() -> None:
    """PasswordPolicyError extends ValidationProblem so it produces HTTP 400."""
    from app.api.errors import ValidationProblem  # noqa: PLC0415
    from app.auth.password import PasswordPolicyError, PasswordPolicyViolation  # noqa: PLC0415

    err = PasswordPolicyError([PasswordPolicyViolation.TOO_SHORT])
    assert isinstance(err, ValidationProblem)
    assert err.status == 400
    assert len(err.errors) == 1
    assert err.errors[0].field == "password"


def test_resend_activation_invalidates_old_token() -> None:
    acct = _make_inactive_account()
    first_raw = issue_activation_token(acct)
    first_hash = acct.activation_token_hash

    actor = Account(
        id=uuid.uuid4(),
        email="admin@example.com",
        user_type=UserType.ADMIN,
        status=AccountStatus.ACTIVE,
    )
    svc = _build_svc(acct)
    new_raw = svc.resend_activation(actor, acct.id)

    assert acct.activation_token_hash != first_hash
    assert new_raw != first_raw


def test_resend_hands_celery_an_encrypted_token(celery_messages) -> None:
    """PRB-074 / SR-022: the resend's broker message holds no raw token, only an envelope."""
    acct = _make_inactive_account()
    actor = Account(
        id=uuid.uuid4(),
        email="admin@example.com",
        user_type=UserType.ADMIN,
        status=AccountStatus.ACTIVE,
    )
    svc = _build_svc(acct)
    raw = svc.resend_activation(actor, acct.id)
    svc._repo.session.commit()

    assert len(celery_messages.sent) == 1
    assert raw not in celery_messages.text()
    assert acct.email not in celery_messages.text()
    args = celery_messages.sent[0][1].body[0]
    assert args[0] == str(acct.id)
    assert decrypt(args[1]) == raw


def test_resend_with_a_failing_encryption_enqueues_nothing(caplog, monkeypatch) -> None:
    """PRB-074 / SR-022: ``encrypt`` raises -> no ``.delay`` (no plaintext fallback) and one
    WARNING naming the account id only; the resend still returns."""
    import logging
    from unittest.mock import patch

    acct = _make_inactive_account()
    actor = Account(
        id=uuid.uuid4(),
        email="admin@example.com",
        user_type=UserType.ADMIN,
        status=AccountStatus.ACTIVE,
    )
    # another test's Alembic ``fileConfig`` can leave this logger disabled
    monkeypatch.setattr(logging.getLogger("app.identity.activation"), "disabled", False)
    with (
        caplog.at_level(logging.DEBUG),
        patch("app.db.crypto.encrypt", side_effect=RuntimeError("key user@example.com")),
        patch("app.workers.email_tasks.send_activation_email") as task,
    ):
        raw = _build_svc(acct).resend_activation(actor, acct.id)

    task.delay.assert_not_called()
    own = [r for r in caplog.records if r.name == "app.identity.activation"]
    assert len(own) == 1 and own[0].levelno == logging.WARNING and own[0].exc_info is None
    text = own[0].getMessage() + str(own[0].__dict__)
    assert str(acct.id) in text and raw not in text and "user@example.com" not in text
