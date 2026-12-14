"""TASK-115 (real DB): the first system administrator command (SR-032 AC 8, SR-025, SR-023).

Runs against PostgreSQL (testcontainers) because the command's guarantees are the database's:
the advisory lock, the unique e-mail and the roles. The prompts are scripted; one test drives the
real process on a pseudo-terminal to look at its real streams and process arguments.
"""

from __future__ import annotations

import fcntl
import getpass
import logging
import os
import pty
import subprocess
import sys
import termios
import threading
import time
import uuid
from collections.abc import Callable, Iterator
from pathlib import Path

import pytest
from sqlalchemy import Engine, create_engine, func, select, text
from sqlalchemy.exc import OperationalError, SQLAlchemyError
from sqlalchemy.orm import Session
from testcontainers.postgres import PostgresContainer

import app.db.models  # noqa: F401 - register every model
from app.auth.password import PasswordService
from app.db import roles
from app.db.models.account import Account, AccountStatus, UserType
from app.db.models.audit import AuditLog, AuditOutcome
from app.db.models.base import Base
from app.db.models.group import Group, GroupMembership, MembershipSource
from app.db.models.password_history import PasswordHistory
from app.db.repositories.account_repo import AccountRepository
from app.identity import bootstrap_sysadmin as bootstrap
from app.identity.bootstrap_sysadmin import (
    BootstrapRefused,
    SysadminFields,
    create_first_sysadmin,
)
from postgres_image import POSTGRES_IMAGE

_DOCKER_SOCKET = os.path.expanduser("~/.docker/run/docker.sock")
if os.path.exists(_DOCKER_SOCKET) and not os.environ.get("DOCKER_HOST"):
    os.environ["DOCKER_HOST"] = f"unix://{_DOCKER_SOCKET}"

_BACKEND_DIR = Path(__file__).parent.parent.parent
GOOD_PW = "Tr0ub4dor&Zebra-77"
FIELDS = SysadminFields(first_name="Ada", surname="Lovelace", email="Ada.Root@Example.org")
_RUNTIME_USER = "medhub_app"
_RUNTIME_PASSWORD = "runtime-pw-4k9x2m7q"


@pytest.fixture(scope="module")
def container() -> Iterator[PostgresContainer]:
    with PostgresContainer(POSTGRES_IMAGE) as c:
        engine = create_engine(c.get_connection_url())
        Base.metadata.create_all(engine)
        engine.dispose()
        yield c


@pytest.fixture(scope="module")
def owner_engine(container: PostgresContainer) -> Iterator[Engine]:
    engine = create_engine(container.get_connection_url())
    yield engine
    engine.dispose()


@pytest.fixture(autouse=True)
def empty_database(owner_engine: Engine) -> None:
    with owner_engine.begin() as conn:
        conn.execute(
            text("TRUNCATE account, group_membership, password_history, audit_log CASCADE")
        )
        conn.execute(text('DELETE FROM "group"'))


def _count(engine: Engine, model: type) -> int:
    with Session(engine) as s:
        return s.execute(select(func.count()).select_from(model)).scalar_one()


def _counts(engine: Engine) -> tuple[int, int, int, int]:
    return tuple(  # type: ignore[return-value]
        _count(engine, m) for m in (Account, PasswordHistory, GroupMembership, AuditLog)
    )


def _add_account(engine: Engine, user_type: UserType, status: AccountStatus, email: str) -> None:
    with Session(engine) as s, s.begin():
        s.add(Account(email=email, user_type=user_type, status=status))


def _script(monkeypatch: pytest.MonkeyPatch, answers: list[str], passwords: list[str]) -> list[str]:
    """Replace the terminal: ``input`` answers in order, ``getpass`` returns the passwords.

    Returns the list that collects the prompts shown.
    """
    monkeypatch.setattr(sys.stdin, "isatty", lambda: True)
    typed = iter(answers)
    asked: list[str] = []

    def answer(prompt: str = "") -> str:
        asked.append(prompt)
        return next(typed)

    monkeypatch.setattr("builtins.input", answer)
    secret = iter(passwords)
    monkeypatch.setattr(getpass, "getpass", lambda prompt="": next(secret))
    return asked


def _run(
    monkeypatch: pytest.MonkeyPatch,
    engine: Engine,
    *,
    answers: list[str] | None = None,
    passwords: list[str] | None = None,
) -> int:
    _script(
        monkeypatch,
        answers or [FIELDS.first_name, FIELDS.surname, FIELDS.email],
        passwords or [GOOD_PW, GOOD_PW],
    )
    return bootstrap.main([], engine=engine)


# ----- AC 1: an empty database gets one active system administrator who can log in ---------------


def test_creates_one_active_system_administrator_who_can_log_in(
    owner_engine: Engine, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
):
    with Session(owner_engine) as s, s.begin():
        auto = Group(name="System administrators", auto_user_type=UserType.SYSADMIN)
        other = Group(name="Doctors", auto_user_type=UserType.DOCTOR)
        s.add_all([auto, other])
        s.flush()
        auto_id = auto.id
    assert _run(monkeypatch, owner_engine) == 0

    with Session(owner_engine) as s:
        accounts = list(s.scalars(select(Account)))
        assert len(accounts) == 1
        account = accounts[0]
        assert account.user_type is UserType.SYSADMIN
        assert account.status is AccountStatus.ACTIVE
        assert (account.first_name, account.surname) == ("Ada", "Lovelace")
        # The same lookup, hash check and status check as LoginService.login
        found = AccountRepository(s).get_by_email("ada.root@example.org")
        assert found is not None and found.id == account.id
        assert found.password_hash is not None
        assert PasswordService().verify(found.password_hash, GOOD_PW)
        assert account.password_changed_at is not None
        assert not PasswordService().is_expired(account)
        history = list(s.scalars(select(PasswordHistory)))
        assert [h.password_hash for h in history] == [account.password_hash]
        memberships = list(s.scalars(select(GroupMembership)))
        assert [(m.group_id, m.source) for m in memberships] == [(auto_id, MembershipSource.AUTO)]
    assert str(account.id) in capsys.readouterr().out


def test_audit_row_names_the_account_and_has_no_actor_and_no_address(
    owner_engine: Engine, monkeypatch: pytest.MonkeyPatch
):
    assert _run(monkeypatch, owner_engine) == 0
    with Session(owner_engine) as s:
        account = s.scalars(select(Account)).one()
        row = s.scalars(select(AuditLog)).one()
    assert row.actor_id is None
    assert row.action == "ACCOUNT_CREATED"
    assert (row.target_type, row.target_id) == ("account", str(account.id))
    assert row.outcome is AuditOutcome.SUCCESS
    assert row.ip is None  # SR-023 AC 6: no address outside a request


# ----- AC 2: a weak password is rejected and nothing is written ----------------------------------


@pytest.mark.parametrize(
    ("password", "rule"),
    [
        ("Sh0rt!a", "TOO_SHORT"),
        ("alllowercase-1234!", "MISSING_UPPERCASE"),
        ("ALLUPPERCASE-1234!", "MISSING_LOWERCASE"),
        ("NoDigitsHere-abc!!", "MISSING_DIGIT"),
        ("NoSpecialChar1234x", "MISSING_SPECIAL"),
        ("Xada.root@example.orgX1!", "CONTAINS_EMAIL"),
    ],
)
def test_a_weak_password_is_rejected_and_nothing_is_written(
    owner_engine: Engine,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    password: str,
    rule: str,
):
    assert _run(monkeypatch, owner_engine, passwords=[password, password]) == 1
    assert _counts(owner_engine) == (0, 0, 0, 0)
    err = capsys.readouterr().err
    assert rule in err
    assert password not in err


def test_two_different_passwords_write_nothing(
    owner_engine: Engine, monkeypatch: pytest.MonkeyPatch
):
    assert _run(monkeypatch, owner_engine, passwords=[GOOD_PW, GOOD_PW + "x"]) == 1
    assert _counts(owner_engine) == (0, 0, 0, 0)


@pytest.mark.parametrize(
    "answers",
    [
        ["", "Lovelace", "ada@example.org"],
        ["Ada", "   ", "ada@example.org"],
        ["Ada", "Lovelace", ""],
        ["Ada", "Lovelace", "not-an-address"],
    ],
)
def test_a_missing_or_malformed_field_writes_nothing(
    owner_engine: Engine, monkeypatch: pytest.MonkeyPatch, answers: list[str]
):
    assert _run(monkeypatch, owner_engine, answers=answers) == 1
    assert _counts(owner_engine) == (0, 0, 0, 0)


def test_an_address_already_registered_writes_nothing(
    owner_engine: Engine, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
):
    _add_account(owner_engine, UserType.DOCTOR, AccountStatus.DELETED, "ada.root@example.org")
    before = _counts(owner_engine)
    assert _run(monkeypatch, owner_engine) == 1
    assert _counts(owner_engine) == before
    assert "already registered" in capsys.readouterr().err


# ----- AC 3: an existing system administrator, in any state, changes nothing ---------------------


@pytest.mark.parametrize("status", list(AccountStatus))
def test_an_existing_system_administrator_in_any_state_changes_nothing(
    owner_engine: Engine,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    status: AccountStatus,
):
    _add_account(owner_engine, UserType.SYSADMIN, status, "someone-else@example.org")
    before = _counts(owner_engine)
    assert _run(monkeypatch, owner_engine) == 1
    assert _counts(owner_engine) == before
    assert "already exists" in capsys.readouterr().err


def test_an_existing_system_administrator_is_reported_before_any_prompt(
    owner_engine: Engine, monkeypatch: pytest.MonkeyPatch
):
    _add_account(owner_engine, UserType.SYSADMIN, AccountStatus.ACTIVE, "someone@example.org")
    asked = _script(monkeypatch, [], [])
    assert bootstrap.main([], engine=owner_engine) == 1
    assert asked == []


def test_the_refusal_is_enforced_inside_the_transaction_too(owner_engine: Engine):
    """Not only by the early look: ``create_first_sysadmin`` itself refuses."""
    _add_account(owner_engine, UserType.SYSADMIN, AccountStatus.DELETED, "gone@example.org")
    with pytest.raises(BootstrapRefused, match="already exists"):
        create_first_sysadmin(owner_engine, FIELDS, GOOD_PW)
    assert _count(owner_engine, Account) == 1


def test_other_account_types_do_not_block_the_command(
    owner_engine: Engine, monkeypatch: pytest.MonkeyPatch
):
    for user_type in (UserType.ADMIN, UserType.DOCTOR, UserType.PATIENT):
        _add_account(owner_engine, user_type, AccountStatus.ACTIVE, f"{user_type.value}@x.org")
    assert _run(monkeypatch, owner_engine) == 0
    assert _count(owner_engine, Account) == 4


def test_two_simultaneous_runs_create_exactly_one(
    owner_engine: Engine, monkeypatch: pytest.MonkeyPatch
):
    """The advisory lock: both runs pass the early look, only one may create.

    A pause is injected after the in-transaction checks. Without the lock both runs sit in that
    window together and both insert.
    """
    real = AccountRepository.get_by_email

    def slow(self: AccountRepository, email: str) -> Account | None:
        found = real(self, email)
        time.sleep(0.6)
        return found

    monkeypatch.setattr(AccountRepository, "get_by_email", slow)
    other_engine = create_engine(owner_engine.url)  # a second connection pool
    outcomes: dict[str, object] = {}

    def run(name: str, engine: Engine, email: str) -> None:
        try:
            outcomes[name] = create_first_sysadmin(
                engine, SysadminFields("Ada", "Lovelace", email), GOOD_PW
            )
        except BootstrapRefused as exc:
            outcomes[name] = exc

    threads = [
        threading.Thread(target=run, args=("a", owner_engine, "a@example.org")),
        threading.Thread(target=run, args=("b", other_engine, "b@example.org")),
    ]
    try:
        for t in threads:
            t.start()
        for t in threads:
            t.join(30)
    finally:
        other_engine.dispose()

    created = [v for v in outcomes.values() if isinstance(v, uuid.UUID)]
    refused = [v for v in outcomes.values() if isinstance(v, BootstrapRefused)]
    assert (len(created), len(refused)) == (1, 1)
    with Session(owner_engine) as s:
        sysadmins = s.scalars(select(Account).where(Account.user_type == UserType.SYSADMIN)).all()
    assert [a.id for a in sysadmins] == created
    assert _count(owner_engine, AuditLog) == 1


# ----- AC 4: no password in output, logs, audit row or process arguments -------------------------


def test_the_password_appears_in_no_output_log_or_stored_row(
    owner_engine: Engine,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    caplog: pytest.LogCaptureFixture,
):
    caplog.set_level(logging.DEBUG)
    argv_before = list(sys.argv)
    assert _run(monkeypatch, owner_engine) == 0
    out, err = capsys.readouterr()
    assert GOOD_PW not in out + err + caplog.text
    assert "ada.root@example.org" not in (out + err + caplog.text).lower()
    assert sys.argv == argv_before
    with owner_engine.connect() as conn:
        audit = conn.execute(text("SELECT row_to_json(a)::text FROM audit_log a")).scalar_one()
        stored = conn.execute(text("SELECT password_hash FROM account")).scalar_one()
    assert GOOD_PW not in audit and GOOD_PW not in stored


def test_the_password_cannot_be_given_as_an_argument(
    owner_engine: Engine, monkeypatch: pytest.MonkeyPatch
):
    _script(monkeypatch, [], [])
    with pytest.raises(SystemExit) as exit_info:
        bootstrap.main(["--password", GOOD_PW], engine=owner_engine)
    assert exit_info.value.code == 2
    assert _counts(owner_engine) == (0, 0, 0, 0)


def test_no_terminal_fails_cleanly_and_writes_nothing(
    owner_engine: Engine, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
):
    monkeypatch.setattr(sys.stdin, "isatty", lambda: False)
    assert bootstrap.main([], engine=owner_engine) == 2
    assert "terminal" in capsys.readouterr().err
    assert _counts(owner_engine) == (0, 0, 0, 0)


def test_interrupting_a_prompt_writes_nothing(
    owner_engine: Engine, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
):
    monkeypatch.setattr(sys.stdin, "isatty", lambda: True)

    def interrupted(prompt: str = "") -> str:
        raise KeyboardInterrupt

    monkeypatch.setattr("builtins.input", interrupted)
    assert bootstrap.main([], engine=owner_engine) == 2
    assert "Aborted" in capsys.readouterr().err
    assert _counts(owner_engine) == (0, 0, 0, 0)


@pytest.mark.parametrize(
    ("error", "hint"),
    [
        (
            OperationalError("SELECT secret-statement", {"p": "secret-param"}, Exception("boom")),
            True,
        ),
        (SQLAlchemyError("secret-text"), False),
    ],
)
def test_a_database_failure_exits_1_names_only_the_class_and_writes_nothing(
    owner_engine: Engine,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    error: SQLAlchemyError,
    hint: bool,
):
    def failing(*args: object, **kwargs: object) -> bool:
        raise error

    monkeypatch.setattr(bootstrap, "_sysadmin_exists", failing)
    assert _run(monkeypatch, owner_engine) == 1
    err = capsys.readouterr().err
    assert f"Failed: {type(error).__name__}. Nothing was changed." in err
    assert "secret" not in err
    assert ("cannot be reached" in err) is hint
    assert _counts(owner_engine) == (0, 0, 0, 0)


def test_an_unreachable_database_exits_1_with_the_hint(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
):
    engine = create_engine(
        "postgresql://u:secret-pw@127.0.0.1:1/none", connect_args={"connect_timeout": 2}
    )
    assert _run(monkeypatch, engine) == 1
    err = capsys.readouterr().err
    assert "Failed: OperationalError. Nothing was changed." in err
    assert "cannot be reached" in err
    assert "secret-pw" not in err


def _process_env(container: PostgresContainer) -> dict[str, str]:
    from tests.conftest import _BASELINE_ENV

    env = {**os.environ, **_BASELINE_ENV}
    env["DATABASE_URL"] = container.get_connection_url().replace("+psycopg2", "")
    env["PYTHONPATH"] = str(_BACKEND_DIR)
    return env


def _drive(
    container: PostgresContainer, answers: list[str], watch: Callable[[int], None] | None = None
) -> tuple[int, str]:
    """Run the real command on a pseudo-terminal; return (exit code, everything it printed)."""
    fd, slave = pty.openpty()

    def take_terminal() -> None:  # runs in the child: the slave becomes its controlling terminal
        fcntl.ioctl(0, termios.TIOCSCTTY, 0)

    child = subprocess.Popen(
        [sys.executable, "-m", "app.identity.bootstrap_sysadmin"],
        stdin=slave,
        stdout=slave,
        stderr=slave,
        env=_process_env(container),
        cwd=_BACKEND_DIR,
        start_new_session=True,
        preexec_fn=take_terminal,  # noqa: PLW1509
    )
    os.close(slave)
    pid = child.pid
    seen = b""
    sent = 0
    deadline = time.monotonic() + 60
    while time.monotonic() < deadline:
        try:
            chunk = os.read(fd, 4096)
        except OSError:
            break
        if not chunk:
            break
        seen += chunk
        if sent < len(answers) and seen.rstrip().endswith((b":", b": ")):
            if watch is not None and sent == len(answers) - 1:
                watch(pid)  # waiting at the second password prompt
            os.write(fd, answers[sent].encode() + b"\n")
            sent += 1
            seen += b"\n"
    os.close(fd)
    return child.wait(timeout=60), seen.decode(errors="replace")


@pytest.mark.skipif(sys.platform == "win32", reason="needs a pseudo-terminal")
def test_the_real_process_leaks_the_password_nowhere(
    container: PostgresContainer, owner_engine: Engine
):
    listings: list[str] = []

    def look(pid: int) -> None:
        listings.append(
            subprocess.run(
                ["ps", "-ww", "-o", "args=", "-p", str(pid)],
                capture_output=True,
                text=True,
                check=False,
            ).stdout
        )

    code, printed = _drive(
        container, ["Ada", "Lovelace", "ada.real@example.org", GOOD_PW, GOOD_PW], watch=look
    )
    assert code == 0, printed
    assert GOOD_PW not in printed
    assert listings and GOOD_PW not in listings[0]
    assert "bootstrap_sysadmin" in listings[0] and len(listings[0].split()) <= 4
    assert _count(owner_engine, Account) == 1


@pytest.mark.skipif(sys.platform == "win32", reason="needs a pseudo-terminal")
def test_the_real_process_without_a_terminal_exits_2_without_a_traceback(
    container: PostgresContainer,
):
    done = subprocess.run(
        [sys.executable, "-m", "app.identity.bootstrap_sysadmin"],
        stdin=subprocess.DEVNULL,
        capture_output=True,
        text=True,
        env=_process_env(container),
        cwd=_BACKEND_DIR,
        check=False,
    )
    assert done.returncode == 2
    assert "terminal" in done.stderr and "Traceback" not in done.stderr


# ----- ADR-0017: the runtime role is enough -------------------------------------------------------


def test_the_runtime_role_can_run_the_command(
    owner_engine: Engine, monkeypatch: pytest.MonkeyPatch
):
    roles.apply(owner_engine, _RUNTIME_USER, _RUNTIME_PASSWORD)
    runtime = create_engine(
        owner_engine.url.set(username=_RUNTIME_USER, password=_RUNTIME_PASSWORD)
    )
    try:
        assert _run(monkeypatch, runtime) == 0
    finally:
        runtime.dispose()
    assert _count(owner_engine, Account) == 1
    assert _count(owner_engine, AuditLog) == 1
