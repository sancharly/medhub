"""TASK-251 (CR-012, PRB-074): the e-mail tasks receive credentials and the erased address as
field-encryption envelopes (SR-022, ADR-0018) and decrypt them inside each attempt.

What reaches Redis is covered at the call sites (``celery_messages``, tests/identity). Here: the
task side. The tasks run through ``Task.apply()`` (Celery's eager retry loop) and ``Task.retry`` is
spied on to read what a retry carries.
"""

from __future__ import annotations

import base64
import logging
import smtplib
import uuid
from typing import Any
from unittest.mock import MagicMock, patch

import pytest
from celery import Task

import app.workers.email_tasks as et
from app.core.config import get_settings
from app.db.crypto import encrypt

ADDRESS = "erased.person@example.org"
CODE = "RETRIEVAL-CODE-7F3K"
TOKEN = "ACTIVATION-TOKEN-9Q2"
ACCOUNT_ID = str(uuid.uuid4())
DATASET_ID = str(uuid.uuid4())


@pytest.fixture(autouse=True)
def _task_loggers(monkeypatch: pytest.MonkeyPatch) -> None:
    """Other tests (an Alembic ``fileConfig``) can leave the module logger disabled."""
    monkeypatch.setattr(logging.getLogger(et.__name__), "disabled", False)


def _activation(args: tuple[Any, ...], smtp: Any = None):
    """``send_activation_email`` with a fake account and SMTP: (result, send, retries)."""
    account = MagicMock()
    account.first_name = "Ada"
    account.email = "account.owner@example.org"
    send = MagicMock(side_effect=smtp)
    retries: list[dict[str, Any]] = []
    original = Task.retry

    def _spy(self: Task, *a: Any, **kw: Any) -> Any:
        retries.append(kw)
        return original(self, *a, **kw)

    with (
        patch("app.db.repositories.session.get_db", side_effect=lambda: iter([MagicMock()])),
        patch("app.db.repositories.account_repo.AccountRepository.get_by_id", return_value=account),
        patch("app.audit.service.AuditService.record"),
        patch.object(et, "_send_smtp", send),
        patch.object(Task, "retry", _spy),
        patch.object(et, "get_settings") as settings,
    ):
        settings.return_value.public_base_url = "https://medhub.example"
        result = et.send_activation_email.apply(args=args)
    return result, send, retries


def _erasure(args: tuple[Any, ...], smtp: Any = None, committed: bool = True):
    send = MagicMock(side_effect=smtp)
    retries: list[dict[str, Any]] = []
    original = Task.retry

    def _spy(self: Task, *a: Any, **kw: Any) -> Any:
        retries.append(kw)
        return original(self, *a, **kw)

    with (
        patch.object(et, "_send_smtp", send),
        patch.object(et, "_erasure_committed", return_value=committed) as check,
        patch.object(Task, "retry", _spy),
    ):
        result = et.send_erasure_code_email.apply(args=args)
    return result, send, retries, check


# --- the e-mail carries the right link, code and address -----------------------------------


def test_activation_e_mail_has_the_decrypted_token_in_the_link() -> None:
    result, send, _ = _activation((ACCOUNT_ID, encrypt(TOKEN)))

    assert result.successful()
    body = send.call_args[0][0].body
    assert f"https://medhub.example/activation/{TOKEN}" in body


def test_erasure_e_mail_has_the_decrypted_address_and_code() -> None:
    result, send, _, _ = _erasure((encrypt(ADDRESS), encrypt(CODE), DATASET_ID))

    assert result.successful()
    notification = send.call_args[0][0]
    assert notification.recipient == ADDRESS
    assert CODE in notification.body


def test_activation_retry_after_smtp_failure_sends_the_same_link_and_carries_no_token() -> None:
    """A failing first attempt: the retry gets the envelope again (no decrypted value in its
    arguments or in the exception) and the second attempt sends the right link."""
    fail_once = [smtplib.SMTPServerDisconnected("connection lost"), None]
    result, send, retries = _activation((ACCOUNT_ID, encrypt(TOKEN)), smtp=fail_once)

    assert result.successful()
    assert send.call_count == 2
    assert all(f"/activation/{TOKEN}" in c.args[0].body for c in send.call_args_list)
    assert len(retries) == 1
    assert TOKEN not in repr(retries)


def test_erasure_retries_carry_no_decrypted_value() -> None:
    """Commit re-checks and SMTP retries: their keyword arguments and exceptions hold neither the
    address nor the code, and the e-mail finally goes to the right address."""

    refused = smtplib.SMTPRecipientsRefused({ADDRESS: (550, b"no " + CODE.encode())})
    result, send, retries, _ = _erasure(
        (encrypt(ADDRESS), encrypt(CODE), DATASET_ID), smtp=[refused, None]
    )

    assert result.successful()
    assert send.call_count == 2
    assert send.call_args[0][0].recipient == ADDRESS
    assert len(retries) == 1
    assert ADDRESS not in repr(retries) and CODE not in repr(retries)
    assert ADDRESS not in str(retries[0]["exc"]) and CODE not in str(retries[0]["exc"])


def test_erasure_final_smtp_failure_names_no_decrypted_value() -> None:
    """After the SMTP retries the task fails; the exception and its traceback hold neither the
    address nor the code (the original ``SMTPRecipientsRefused`` carries the address)."""

    def refused(*_a: object, **_k: object) -> None:
        raise smtplib.SMTPRecipientsRefused({ADDRESS: (550, b"no")})

    result, _, _, _ = _erasure((encrypt(ADDRESS), encrypt(CODE), DATASET_ID), smtp=refused)

    assert result.failed()
    shown = f"{result.result!r} {result.result} {result.traceback}"
    assert ADDRESS not in shown and CODE not in shown
    assert "SMTPRecipientsRefused" in shown


# --- retired keys --------------------------------------------------------------------------


def test_a_message_queued_under_a_retired_key_is_still_sent(monkeypatch) -> None:
    """ADR-0018: the key is rotated while the message waits in the queue; the retired key
    still decrypts it, and the e-mail is right."""
    old_key = get_settings().at_rest_encryption_key.get_secret_value()
    queued = (ACCOUNT_ID, encrypt(TOKEN))
    queued_erasure = (encrypt(ADDRESS), encrypt(CODE), DATASET_ID)

    new_key = base64.urlsafe_b64encode(b"n" * 32).decode()
    monkeypatch.setenv("AT_REST_ENCRYPTION_KEY", new_key)
    monkeypatch.setenv("AT_REST_ENCRYPTION_KEY_ID", "rotated")
    monkeypatch.setenv("AT_REST_ENCRYPTION_RETIRED_KEYS", f"test:{old_key}")
    get_settings.cache_clear()

    result, send, _ = _activation(queued)
    assert result.successful()
    assert f"/activation/{TOKEN}" in send.call_args[0][0].body

    result, send, _, _ = _erasure(queued_erasure)
    assert result.successful()
    assert send.call_args[0][0].recipient == ADDRESS and CODE in send.call_args[0][0].body


# --- undecryptable arguments ---------------------------------------------------------------


def _tampered(envelope: str) -> str:
    head, kid, payload = envelope.split(":", 2)
    raw = bytearray(base64.urlsafe_b64decode(payload))
    raw[-1] ^= 1
    return f"{head}:{kid}:{base64.urlsafe_b64encode(bytes(raw)).decode()}"


def _unknown_key(envelope: str) -> str:
    return envelope.replace(":test:", ":gone:", 1)


_BAD = {
    "plaintext": lambda value: value,  # a message queued by an older version
    "tampered": lambda value: _tampered(encrypt(value)),
    "unknown key id": lambda value: _unknown_key(encrypt(value)),
    "not a string": lambda _value: None,
}


@pytest.mark.parametrize("kind", list(_BAD))
def test_activation_with_an_undecryptable_token_sends_nothing(kind, caplog) -> None:
    bad = _BAD[kind](TOKEN)
    with caplog.at_level(logging.DEBUG):
        result, send, retries = _activation((ACCOUNT_ID, bad))

    assert result.successful()  # ends; not retried
    send.assert_not_called()
    assert retries == []
    errors = [r for r in caplog.records if r.levelno == logging.ERROR and r.name == et.__name__]
    assert len(errors) == 1 and ACCOUNT_ID in errors[0].getMessage()
    # The task's own records. Celery's trace records show the message's ``args`` (here the value
    # the test supplied); a worker redacts them (TASK-138, test_email_tasks_logging.py).
    own = [r for r in caplog.records if r.name == et.__name__]
    everything = "\n".join(r.getMessage() + str(r.__dict__) for r in own)
    assert TOKEN not in everything
    if isinstance(bad, str):
        assert bad not in everything
    assert all(r.exc_info is None for r in errors)


@pytest.mark.parametrize("kind", list(_BAD))
@pytest.mark.parametrize("which", ["address", "code"])
def test_erasure_with_an_undecryptable_argument_sends_nothing(kind, which, caplog) -> None:
    address, code = encrypt(ADDRESS), encrypt(CODE)
    bad = _BAD[kind](ADDRESS if which == "address" else CODE)
    args = (bad, code, DATASET_ID) if which == "address" else (address, bad, DATASET_ID)
    with caplog.at_level(logging.DEBUG):
        result, send, retries, check = _erasure(args)

    assert result.successful()  # ends; not retried
    send.assert_not_called()
    check.assert_not_called()
    assert retries == []
    errors = [r for r in caplog.records if r.levelno == logging.ERROR and r.name == et.__name__]
    assert len(errors) == 1 and DATASET_ID in errors[0].getMessage()
    # The task's own records. Celery's trace records show the message's ``args`` (here the value
    # the test supplied); a worker redacts them (TASK-138, test_email_tasks_logging.py).
    own = [r for r in caplog.records if r.name == et.__name__]
    everything = "\n".join(r.getMessage() + str(r.__dict__) for r in own)
    assert ADDRESS not in everything and CODE not in everything
    if isinstance(bad, str):
        assert bad not in everything
    assert all(r.exc_info is None for r in errors)
