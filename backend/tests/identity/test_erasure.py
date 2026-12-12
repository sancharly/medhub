"""TASK-035: Erasure service tests."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from unittest.mock import MagicMock

import fakeredis
import pytest

from app.api.errors import AuthorizationError, UnauthenticatedError
from app.auth.password import PasswordService
from app.auth.session import SessionService
from app.authz.service import AuthorizationService
from app.db.crypto import decrypt
from app.db.models.account import Account, AccountStatus, UserType
from app.db.models.anonymized_dataset import AnonymizedDataset
from app.identity.erasure import ErasureService


@pytest.fixture(autouse=True)
def _no_broker(request: pytest.FixtureRequest):
    """No broker in unit tests: ``.delay`` is a no-op unless a test patches it itself or asks for
    ``celery_messages``, which builds the real message and stops before the broker."""
    from unittest.mock import patch  # noqa: PLC0415

    if "celery_messages" in request.fixturenames:
        yield
        return
    with patch("app.workers.email_tasks.send_erasure_code_email.delay"):
        yield


def _make_account(user_type: UserType = UserType.PATIENT) -> Account:
    return Account(
        id=uuid.uuid4(),
        email="user@example.com",
        user_type=user_type,
        status=AccountStatus.ACTIVE,
    )


def _build_svc(account: Account | None) -> ErasureService:
    mock_repo = MagicMock()
    mock_repo.get_by_id_for_update.return_value = account

    mock_dataset_repo = MagicMock()

    # Make add() set an id on the dataset
    def fake_add(dataset):
        dataset.id = uuid.uuid4()
        return dataset

    mock_dataset_repo.add.side_effect = fake_add

    r = fakeredis.FakeRedis()
    session_svc = SessionService(r)
    pw_svc = PasswordService()
    mock_audit = MagicMock()

    return ErasureService(
        mock_repo, mock_dataset_repo, session_svc, pw_svc, mock_audit, _authz(), _erasure_repo()
    )


def _erasure_repo() -> MagicMock:
    repo = MagicMock()
    repo.entries_with_attachments.return_value = []
    return repo


def _authz() -> AuthorizationService:
    return AuthorizationService(MagicMock(), MagicMock())


def test_sysadmin_can_erase_any_account() -> None:
    actor = _make_account(UserType.SYSADMIN)
    target = _make_account(UserType.PATIENT)
    svc = _build_svc(target)
    result = svc.delete(actor, target.id)
    assert result.retrieval_code is not None
    assert target.status == AccountStatus.DELETED


def test_erase_severs_pii() -> None:
    actor = _make_account(UserType.SYSADMIN)
    target = _make_account(UserType.PATIENT)
    target.first_name = "Alice"
    target.surname = "Smith"
    svc = _build_svc(target)
    svc.delete(actor, target.id)
    assert target.first_name is None
    assert target.surname is None
    assert "deleted.invalid" in target.email


def test_erase_severs_password_hash() -> None:
    actor = _make_account(UserType.SYSADMIN)
    target = _make_account(UserType.PATIENT)
    target.password_hash = "$argon2id$secret"
    svc = _build_svc(target)
    svc.delete(actor, target.id)
    assert target.password_hash is None


def test_erase_generates_retrieval_code() -> None:
    actor = _make_account(UserType.SYSADMIN)
    target = _make_account(UserType.PATIENT)
    svc = _build_svc(target)
    result = svc.delete(actor, target.id)
    assert len(result.retrieval_code) > 20


def test_erase_stores_argon2id_hash_not_plaintext() -> None:
    actor = _make_account(UserType.SYSADMIN)
    target = _make_account(UserType.PATIENT)
    mock_repo = MagicMock()
    mock_repo.get_by_id_for_update.return_value = target
    mock_dataset_repo = MagicMock()
    stored_datasets: list[AnonymizedDataset] = []

    def capture_add(dataset):
        dataset.id = uuid.uuid4()
        stored_datasets.append(dataset)
        return dataset

    mock_dataset_repo.add.side_effect = capture_add

    r = fakeredis.FakeRedis()
    svc = ErasureService(
        mock_repo,
        mock_dataset_repo,
        SessionService(r),
        PasswordService(),
        MagicMock(),
        _authz(),
        _erasure_repo(),
    )

    result = svc.delete(actor, target.id)

    assert len(stored_datasets) == 1
    ds = stored_datasets[0]
    # Hash must be Argon2id, not the raw code
    assert ds.code_hash.startswith("$argon2id$")
    assert result.retrieval_code not in ds.code_hash


def test_erase_audits_deletion_and_anonymization() -> None:
    actor = _make_account(UserType.SYSADMIN)
    target = _make_account(UserType.PATIENT)
    mock_repo = MagicMock()
    mock_repo.get_by_id_for_update.return_value = target
    mock_dataset_repo = MagicMock()

    def fake_add(dataset):
        dataset.id = uuid.uuid4()
        return dataset

    mock_dataset_repo.add.side_effect = fake_add

    r = fakeredis.FakeRedis()
    mock_audit = MagicMock()
    svc = ErasureService(
        mock_repo,
        mock_dataset_repo,
        SessionService(r),
        PasswordService(),
        mock_audit,
        _authz(),
        _erasure_repo(),
    )

    svc.delete(actor, target.id)
    calls = str(mock_audit.record.call_args_list)
    assert "ACCOUNT_DELETED" in calls
    assert "DATA_ANONYMIZED" in calls


def test_patient_can_erase_own_account() -> None:
    target = _make_account(UserType.PATIENT)
    svc = _build_svc(target)
    result = svc.delete(target, target.id)  # self-erasure
    assert result.dataset_id is not None


def test_non_sysadmin_cannot_erase_other_account() -> None:
    actor = _make_account(UserType.PATIENT)
    target = _make_account(UserType.PATIENT)
    svc = _build_svc(target)
    with pytest.raises(AuthorizationError):
        svc.delete(actor, target.id)


def test_retrieve_anonymized_valid_code() -> None:
    pw_svc = PasswordService()

    raw_code = "valid-retrieval-code-abc123"
    stored_hash = pw_svc.hash(raw_code)

    ds = AnonymizedDataset(
        id=uuid.uuid4(),
        code_hash=stored_hash,
        payload={},
        retention_deadline=datetime.now(UTC) + timedelta(days=1825),
    )
    mock_dataset_repo = MagicMock()
    mock_dataset_repo.list.return_value = [ds]

    r = fakeredis.FakeRedis()
    svc = ErasureService(
        MagicMock(),
        mock_dataset_repo,
        SessionService(r),
        pw_svc,
        MagicMock(),
        _authz(),
        _erasure_repo(),
    )

    result = svc.retrieve_anonymized(raw_code)
    assert result.id == ds.id


def test_retrieve_anonymized_wrong_code_raises() -> None:
    pw_svc = PasswordService()
    ds = AnonymizedDataset(
        id=uuid.uuid4(),
        code_hash=pw_svc.hash("correct-code"),
        payload={},
        retention_deadline=datetime.now() + timedelta(days=1825),
    )
    mock_dataset_repo = MagicMock()
    mock_dataset_repo.list.return_value = [ds]

    r = fakeredis.FakeRedis()
    svc = ErasureService(
        MagicMock(),
        mock_dataset_repo,
        SessionService(r),
        pw_svc,
        MagicMock(),
        _authz(),
        _erasure_repo(),
    )

    with pytest.raises(UnauthenticatedError):
        svc.retrieve_anonymized("wrong-code")


def test_retrieve_anonymized_expired_deadline_raises() -> None:
    """retrieve_anonymized with expired retention_deadline raises NotFoundError."""
    from app.api.errors import NotFoundError  # noqa: PLC0415

    pw_svc = PasswordService()
    raw_code = "valid-but-expired-code"
    ds = AnonymizedDataset(
        id=uuid.uuid4(),
        code_hash=pw_svc.hash(raw_code),
        payload={},
        # Set deadline in the past
        retention_deadline=datetime.now(UTC) - timedelta(days=1),
    )
    mock_dataset_repo = MagicMock()
    mock_dataset_repo.list.return_value = [ds]

    r = fakeredis.FakeRedis()
    svc = ErasureService(
        MagicMock(),
        mock_dataset_repo,
        SessionService(r),
        pw_svc,
        MagicMock(),
        _authz(),
        _erasure_repo(),
    )

    with pytest.raises(NotFoundError):
        svc.retrieve_anonymized(raw_code)


def test_erase_enqueues_email_with_pre_erasure_address() -> None:
    """_erase enqueues send_erasure_code_email with the original email before severing PII."""
    from unittest.mock import patch  # noqa: PLC0415

    actor = _make_account(UserType.SYSADMIN)
    target = _make_account(UserType.PATIENT)
    target.email = "original@example.com"

    svc = _build_svc(target)

    with patch("app.workers.email_tasks.send_erasure_code_email") as mock_task:
        result = svc.delete(actor, target.id)
        mock_task.delay.assert_called_once()
        recipient, code, dataset_id = mock_task.delay.call_args.args
        # PRB-074: the broker gets envelopes, never the address or the code
        assert "original@example.com" not in recipient and result.retrieval_code not in code
        assert decrypt(recipient) == "original@example.com"
        assert decrypt(code) == result.retrieval_code
        # the task gates the e-mail on this dataset being committed (TASK-228, PRB-083)
        assert dataset_id == str(svc._dataset_repo.add.call_args.args[0].id)  # noqa: SLF001
        # The PII was severed — account email is now anonymized
        assert "deleted.invalid" in target.email


def _failing_delay():
    """Patch the task so that ``.delay`` fails as an unreachable broker does."""
    from unittest.mock import patch  # noqa: PLC0415

    return patch(
        "app.workers.email_tasks.send_erasure_code_email.delay",
        side_effect=ConnectionError(
            "redis://user:secret@broker:6379 unreachable: owner@example.com"
        ),
    )


def test_erasure_enqueue_failure_raises_retryable_problem_and_keeps_sessions() -> None:
    """SR-024 AC 6 (TS-004 TC-004.4): the e-mail is enqueued before the sessions are killed, so
    a failed enqueue raises a retryable 503 problem and leaves the sessions alone."""
    from app.api.errors import ErasureNotificationUnavailableProblem  # noqa: PLC0415

    actor = _make_account(UserType.SYSADMIN)
    target = _make_account(UserType.PATIENT)
    svc = _build_svc(target)
    r = svc._session_svc._redis  # noqa: SLF001
    live = svc._session_svc.create_session(target).session  # noqa: SLF001
    assert r.exists(f"session:{live.session_id}")

    with _failing_delay(), pytest.raises(ErasureNotificationUnavailableProblem) as caught:
        svc.delete(actor, target.id)

    assert caught.value.status == 503
    assert caught.value.headers is not None and "Retry-After" in caught.value.headers
    assert caught.value.type_slug == "erasure-notification-unavailable"
    assert "example.com" not in caught.value.detail and "secret" not in caught.value.detail
    assert r.exists(f"session:{live.session_id}"), "sessions must not be invalidated"
    # The audit rows are written after the enqueue, so none was recorded.
    assert svc._audit_svc.record.call_count == 0  # type: ignore[attr-defined]  # noqa: SLF001


def test_erasure_enqueue_failure_logs_warning_without_personal_data(
    caplog: pytest.LogCaptureFixture, monkeypatch: pytest.MonkeyPatch
) -> None:
    """SR-043 AC 1 (TC-017.7; the RISK-009 erasure-site log-capture test): one WARNING, with the
    dataset id only: no address, no code, no broker URL, no traceback."""
    import logging  # noqa: PLC0415

    from app.api.errors import ErasureNotificationUnavailableProblem  # noqa: PLC0415

    # An Alembic ``fileConfig`` in another test can leave existing loggers disabled.
    monkeypatch.setattr(logging.getLogger("app.identity.erasure"), "disabled", False)
    actor = _make_account(UserType.SYSADMIN)
    target = _make_account(UserType.PATIENT)
    target.email = "owner@example.com"
    svc = _build_svc(target)

    with (
        caplog.at_level(logging.DEBUG),
        _failing_delay(),
        pytest.raises(ErasureNotificationUnavailableProblem),
    ):
        svc.delete(actor, target.id)

    records = [r for r in caplog.records if r.name == "app.identity.erasure"]
    assert len(records) == 1 and records[0].levelno == logging.WARNING
    assert records[0].exc_info is None
    text = records[0].getMessage() + str(records[0].__dict__)
    for forbidden in ("owner@example.com", "secret", "broker", "redis://"):
        assert forbidden not in text


def test_retrieval_code_not_in_audit_log() -> None:
    """The retrieval code must not appear in any audit record."""
    actor = _make_account(UserType.SYSADMIN)
    target = _make_account(UserType.PATIENT)
    mock_repo = MagicMock()
    mock_repo.get_by_id_for_update.return_value = target
    mock_dataset_repo = MagicMock()

    def fake_add(dataset):
        dataset.id = uuid.uuid4()
        return dataset

    mock_dataset_repo.add.side_effect = fake_add

    r = fakeredis.FakeRedis()
    mock_audit = MagicMock()
    svc = ErasureService(
        mock_repo,
        mock_dataset_repo,
        SessionService(r),
        PasswordService(),
        mock_audit,
        _authz(),
        _erasure_repo(),
    )

    from unittest.mock import patch  # noqa: PLC0415

    with patch("app.workers.email_tasks.send_erasure_code_email"):
        result = svc.delete(actor, target.id)

    # Confirm the raw retrieval code never appears in any audit call
    all_audit_calls = str(mock_audit.record.call_args_list)
    assert result.retrieval_code not in all_audit_calls


def test_erase_hands_celery_an_encrypted_address_and_code(celery_messages) -> None:
    """PRB-074 / SR-022, RISK-008: the broker message holds neither the erased user's address nor
    the retrieval code (headers, ``argsrepr``, body); both are envelopes of the right values."""
    actor = _make_account(UserType.SYSADMIN)
    target = _make_account(UserType.PATIENT)
    target.email = "erased.person@example.com"
    svc = _build_svc(target)

    result = svc.delete(actor, target.id)

    assert len(celery_messages.sent) == 1
    text = celery_messages.text()
    assert "erased.person@example.com" not in text and result.retrieval_code not in text
    recipient, code, dataset_id = celery_messages.sent[0][1].body[0]
    assert decrypt(recipient) == "erased.person@example.com"
    assert decrypt(code) == result.retrieval_code
    assert dataset_id == str(svc._dataset_repo.add.call_args.args[0].id)  # noqa: SLF001


def test_erasure_with_a_failing_encryption_fails_closed_and_enqueues_nothing(
    caplog: pytest.LogCaptureFixture, monkeypatch: pytest.MonkeyPatch
) -> None:
    """PRB-074 / SR-022: ``encrypt`` raises -> the erasure fails as for an unreachable broker (503),
    ``.delay`` is never called (no plaintext fallback), the sessions stay and no value is logged."""
    import logging  # noqa: PLC0415
    from unittest.mock import patch  # noqa: PLC0415

    from app.api.errors import ErasureNotificationUnavailableProblem  # noqa: PLC0415

    actor = _make_account(UserType.SYSADMIN)
    target = _make_account(UserType.PATIENT)
    target.email = "erased.person@example.com"
    svc = _build_svc(target)
    r = svc._session_svc._redis  # noqa: SLF001
    live = svc._session_svc.create_session(target).session  # noqa: SLF001
    # another test's Alembic ``fileConfig`` can leave this logger disabled
    monkeypatch.setattr(logging.getLogger("app.identity.erasure"), "disabled", False)

    with (
        caplog.at_level(logging.DEBUG),
        patch("app.db.crypto.encrypt", side_effect=RuntimeError("key erased.person@example.com")),
        patch("app.workers.email_tasks.send_erasure_code_email.delay") as delay,
        pytest.raises(ErasureNotificationUnavailableProblem),
    ):
        svc.delete(actor, target.id)

    delay.assert_not_called()
    assert r.exists(f"session:{live.session_id}"), "sessions must not be invalidated"
    assert svc._audit_svc.record.call_count == 0  # type: ignore[attr-defined]  # noqa: SLF001
    own = [rec for rec in caplog.records if rec.name == "app.identity.erasure"]
    assert len(own) == 1 and own[0].levelno == logging.WARNING and own[0].exc_info is None
    assert "erased.person@example.com" not in own[0].getMessage() + str(own[0].__dict__)
