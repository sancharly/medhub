"""First system administrator: ``python -m app.identity.bootstrap_sysadmin`` (SR-032 AC 8).

A host command, run as
``docker compose run --rm backend python -m app.identity.bootstrap_sysadmin`` on an installation
that has no system administrator. It is not reachable through the application's network
interfaces: there is no HTTP route, and ``compose run`` publishes no port.

The operator types the first name, surname and e-mail address at the prompts and the password
twice, hidden (``getpass``). The command takes no arguments, and the password is never read from an
argument, an environment variable or a file, so it is in no process listing. It prints identifiers
and rule names only, never the password, a hash or the e-mail address. It needs a terminal (the one
``compose run`` allocates) and stops with exit code 2 without one.

It connects with ``DATABASE_URL``, the runtime role (ADR-0017): it needs only INSERT on the tables
it fills and no schema privilege. In one transaction it takes a PostgreSQL advisory lock, refuses if
any ``SYSADMIN`` account exists in any state (a deleted one included), then creates the account
ACTIVE with its password history and automatic group memberships and records ``ACCOUNT_CREATED``
without an acting user. ``AccountService.create`` needs an acting user and creates the account
INACTIVE, so the command uses the services and repositories below it.

Exit codes: 0 created; 1 refused (a system administrator exists, a field or the password is
rejected, the passwords differ, the e-mail is taken, the database failed, with a hint when it
cannot be reached); 2 no terminal, or
interrupted. A refusal changes nothing.
"""

from __future__ import annotations

import argparse
import getpass
import sys
import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, datetime

from sqlalchemy import Engine, exists, select, text
from sqlalchemy.exc import OperationalError, SQLAlchemyError
from sqlalchemy.orm import Session

from app.audit.actions import AuditAction
from app.audit.service import AuditService
from app.auth.password import PasswordPolicyError, PasswordService
from app.db.models.account import Account, AccountStatus, UserType
from app.db.models.audit import AuditOutcome
from app.db.repositories.account_repo import AccountRepository
from app.db.repositories.audit_repo import AuditRepository
from app.db.repositories.group_repo import GroupRepository
from app.db.repositories.password_history_repo import PasswordHistoryRepository
from app.groups.auto_membership import sync_automatic_membership

EXIT_OK = 0
EXIT_REFUSED = 1
EXIT_NO_TERMINAL = 2

# One fixed key for the whole application: two runs queue on it, whatever their e-mail address.
_ADVISORY_LOCK_KEY = 0x4D48_5359  # "MHSY"


class BootstrapRefused(Exception):
    """The command changes nothing. The message is shown to the operator: no secret in it."""


@dataclass(frozen=True)
class SysadminFields:
    first_name: str
    surname: str
    email: str


def _sysadmin_exists(session: Session) -> bool:
    """True when an account of type SYSADMIN exists in any state, DELETED included."""
    return bool(
        session.execute(select(exists().where(Account.user_type == UserType.SYSADMIN))).scalar_one()
    )


def create_first_sysadmin(engine: Engine, fields: SysadminFields, password: str) -> uuid.UUID:
    """Create the first system administrator in one transaction, or raise ``BootstrapRefused``."""
    email = fields.email.strip().lower()
    first_name = fields.first_name.strip()
    surname = fields.surname.strip()
    if not (first_name and surname and email):
        raise BootstrapRefused("First name, surname and e-mail address are all required.")
    if "@" not in email or any(c.isspace() for c in email):
        raise BootstrapRefused("The e-mail address is not valid.")

    account = Account(
        email=email,
        user_type=UserType.SYSADMIN,
        status=AccountStatus.ACTIVE,
        first_name=first_name,
        surname=surname,
    )
    passwords = PasswordService()
    try:
        passwords.validate_policy(account, password, skip_history=True)
    except PasswordPolicyError as exc:
        rules = ", ".join(v.value for v in exc.violations)
        raise BootstrapRefused(
            f"The password does not meet the password policy: {rules}."
        ) from None
    password_hash = passwords.hash(password)

    with Session(engine) as session, session.begin():
        # Released at the end of the transaction: a second run waits here, then finds the account.
        session.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": _ADVISORY_LOCK_KEY})
        if _sysadmin_exists(session):
            raise BootstrapRefused(
                "A system administrator account already exists. Nothing was changed."
            )
        accounts = AccountRepository(session)
        if accounts.get_by_email(email) is not None:
            raise BootstrapRefused("That e-mail address is already registered.")

        account.password_hash = password_hash
        account.password_changed_at = datetime.now(UTC)
        accounts.add(account)
        PasswordService(PasswordHistoryRepository(session)).record_history(
            account.id, password_hash
        )
        sync_automatic_membership(account, GroupRepository(session))
        AuditService(AuditRepository(session)).record(
            actor=None,
            action=AuditAction.ACCOUNT_CREATED,
            target_type="account",
            target_id=str(account.id),
            outcome=AuditOutcome.SUCCESS,
            ip=None,
        )
        account_id = account.id
    return account_id


def _read_password() -> str:
    first = getpass.getpass("Password: ")
    second = getpass.getpass("Repeat the password: ")
    if first != second:
        raise BootstrapRefused("The two passwords differ.")
    return first


def main(argv: Sequence[str] | None = None, *, engine: Engine | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="python -m app.identity.bootstrap_sysadmin",
        description=(
            "Create the first system administrator of a new installation. Asks for the first "
            "name, surname, e-mail address and, twice and hidden, the password. Takes no "
            "arguments: a password is never read from an argument, variable or file. Run it "
            "with `docker compose run --rm backend` (that allocates the terminal it needs)."
        ),
    )
    parser.parse_args(argv)

    if not sys.stdin.isatty():
        print(
            "This command needs a terminal to read the password. Run it with "
            "`docker compose run --rm backend python -m app.identity.bootstrap_sysadmin` "
            "and without -T.",
            file=sys.stderr,
        )
        return EXIT_NO_TERMINAL

    if engine is None:
        from app.db.repositories.session import get_engine  # noqa: PLC0415

        engine = get_engine()

    try:
        with Session(engine) as session:
            if _sysadmin_exists(session):
                raise BootstrapRefused(
                    "A system administrator account already exists. Nothing was changed."
                )
        fields = SysadminFields(
            first_name=input("First name: "),
            surname=input("Surname: "),
            email=input("E-mail address: "),
        )
        account_id = create_first_sysadmin(engine, fields, _read_password())
    except BootstrapRefused as exc:
        print(f"Refused: {exc}", file=sys.stderr)
        return EXIT_REFUSED
    except (EOFError, KeyboardInterrupt):
        print("\nAborted. Nothing was changed.", file=sys.stderr)
        return EXIT_NO_TERMINAL
    except SQLAlchemyError as exc:
        # Only the class: a database error text can carry statement parameters.
        print(f"Failed: {type(exc).__name__}. Nothing was changed.", file=sys.stderr)
        if isinstance(exc, OperationalError):
            print(
                "The database cannot be reached. Is the stack started "
                "(`docker compose up -d`, then `db-migrate` exited 0)?",
                file=sys.stderr,
            )
        return EXIT_REFUSED

    print(f"Created the system administrator account {account_id}. It can log in now.")
    return EXIT_OK


if __name__ == "__main__":
    from app.core.logging import configure_logging

    configure_logging()
    sys.exit(main())
