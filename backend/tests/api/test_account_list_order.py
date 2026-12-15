"""TASK-266 (CR-012 D-14, PRB-112): the account list is complete and in a defined order.

SR-034 AC 1, AC 4 and AC 5, SR-032, TS-003. Requests go through ``create_app()`` with the real
``get_db`` against a PostgreSQL container. The order is surname, first name, then id, ignoring
case; an account without a name comes last.
"""

from __future__ import annotations

import random
import uuid
from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, delete
from sqlalchemy.orm import Session, sessionmaker
from testcontainers.postgres import PostgresContainer

import app.db.models  # noqa: F401 — register all models
from app.api.deps import get_current_user
from app.db.models.account import Account, AccountStatus, UserType
from app.db.models.audit import AuditLog
from app.db.models.base import Base
from app.main import create_app
from postgres_image import POSTGRES_IMAGE

_SURNAMES = ["smith", "Smith", "SMITH", "jones", "Jones", "de la Cruz", "Zimmer", "adams", "Adams"]
_FIRST_NAMES = ["anna", "Anna", "bob", "Bob", "Carl", "dora"]


@pytest.fixture(scope="module")
def pg_engine():
    with PostgresContainer(POSTGRES_IMAGE) as container:
        engine = create_engine(container.get_connection_url())
        Base.metadata.create_all(engine)
        yield engine
        Base.metadata.drop_all(engine)
        engine.dispose()


@pytest.fixture
def factory(pg_engine, monkeypatch) -> Iterator[sessionmaker[Session]]:
    monkeypatch.setattr("app.db.repositories.session.get_engine", lambda: pg_engine)
    maker = sessionmaker(bind=pg_engine)
    yield maker
    with maker() as s:
        for model in (AuditLog, Account):
            s.execute(delete(model))
        s.commit()


def _make_accounts(factory, count: int) -> list[Account]:
    """``count`` accounts in a shuffled insertion order, with ties and an unnamed one."""
    rng = random.Random(266)
    rows = [
        Account(
            email=f"n{i}-{uuid.uuid4().hex}@example.com",
            user_type=UserType.PATIENT,
            status=AccountStatus.ACTIVE,
            first_name=rng.choice(_FIRST_NAMES),
            surname=rng.choice(_SURNAMES),
        )
        for i in range(count - 1)
    ]
    rows.append(
        Account(
            email=f"unnamed-{uuid.uuid4().hex}@example.com",
            user_type=UserType.PATIENT,
            status=AccountStatus.INACTIVE,
        )
    )
    rng.shuffle(rows)
    with factory() as s:
        s.add_all(rows)
        s.commit()
        for row in rows:
            s.refresh(row)
            s.expunge(row)
    return rows


def _sysadmin(factory) -> Account:
    return _make_one(factory, UserType.SYSADMIN)


def _make_one(factory, user_type: UserType) -> Account:
    acct = Account(
        email=f"{uuid.uuid4().hex}@example.com",
        user_type=user_type,
        status=AccountStatus.ACTIVE,
        first_name="Root",
        surname="Admin",
    )
    with factory() as s:
        s.add(acct)
        s.commit()
        s.refresh(acct)
        s.expunge(acct)
    return acct


def _client(actor: Account) -> TestClient:
    application = create_app()
    application.dependency_overrides[get_current_user] = lambda: actor
    return TestClient(application, raise_server_exceptions=False)


def _expected_order(accounts: list[Account]) -> list[str]:
    def key(a: Account):
        return (
            a.surname is None,
            (a.surname or "").lower(),
            a.first_name is None,
            (a.first_name or "").lower(),
            a.id,
        )

    return [str(a.id) for a in sorted(accounts, key=key)]


def _all_pages(client: TestClient, page_size: int) -> tuple[list[str], int]:
    ids: list[str] = []
    page = 1
    total = 0
    while True:
        response = client.get("/api/v1/accounts", params={"page": page, "page_size": page_size})
        assert response.status_code == 200
        body = response.json()
        total = body["total"]
        ids.extend(item["id"] for item in body["items"])
        if len(body["items"]) < page_size:
            return ids, total
        page += 1


def test_the_21st_to_23rd_accounts_are_reachable_on_page_2(factory) -> None:
    """AC 1: 23 accounts, page_size 20: page 2 holds the other three and the pages are disjoint."""
    root = _sysadmin(factory)
    _make_accounts(factory, 22)  # 22 + the administrator = 23
    client = _client(root)

    first = client.get("/api/v1/accounts", params={"page": 1, "page_size": 20}).json()
    second = client.get("/api/v1/accounts", params={"page": 2, "page_size": 20}).json()

    assert first["total"] == second["total"] == 23
    assert (len(first["items"]), len(second["items"])) == (20, 3)
    ids_first = {i["id"] for i in first["items"]}
    ids_second = {i["id"] for i in second["items"]}
    assert not ids_first & ids_second
    assert len(ids_first | ids_second) == 23


def test_accounts_are_ordered_by_surname_first_name_and_id_and_pages_cover_all(factory) -> None:
    """AC 2: 45 accounts, page_size 20: the union of the pages is every account, in the defined
    order, and a second call gives the same order."""
    root = _sysadmin(factory)
    made = _make_accounts(factory, 44) + [root]
    client = _client(root)

    ids, total = _all_pages(client, 20)

    assert total == 45
    assert len(ids) == len(set(ids)) == 45
    assert ids == _expected_order(made)
    assert _all_pages(client, 20)[0] == ids


def test_an_administrator_sees_the_same_order(factory) -> None:
    """AC 2: the administrator's projection of the list keeps the order."""
    root = _make_one(factory, UserType.ADMIN)
    made = _make_accounts(factory, 24) + [root]
    client = _client(root)

    ids, total = _all_pages(client, 10)

    assert total == 25
    assert ids == _expected_order(made)
