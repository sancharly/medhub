"""TASK-270 (PRB-114, CR-012): a group member is added by account id or by e-mail address.

SR-014 AC 3, SR-027 AC 3 (TS-005). Requests go through ``create_app()`` with the real ``get_db``
against a PostgreSQL container. The audit row names the account id only, never the address
(SR-023).
"""

from __future__ import annotations

import logging
import uuid
from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, delete, select
from sqlalchemy.orm import Session, sessionmaker
from testcontainers.postgres import PostgresContainer

import app.db.models  # noqa: F401 — register all models
from app.api.deps import get_current_user
from app.audit.actions import AuditAction
from app.auth.password import PasswordService
from app.db.models.account import Account, AccountStatus, UserType
from app.db.models.audit import AuditLog
from app.db.models.base import Base
from app.db.models.group import Group, GroupMembership, MembershipSource
from app.main import create_app
from postgres_image import POSTGRES_IMAGE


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
        for model in (GroupMembership, Group, AuditLog, Account):
            s.execute(delete(model))
        s.commit()


def _account(factory, user_type: UserType, email: str | None = None) -> Account:
    acct = Account(
        email=email or f"{uuid.uuid4().hex}@example.com",
        password_hash=PasswordService().hash("Correct-Horse-Battery-9!"),
        user_type=user_type,
        status=AccountStatus.ACTIVE,
    )
    with factory() as s:
        s.add(acct)
        s.commit()
        s.refresh(acct)
        s.expunge(acct)
    return acct


@pytest.fixture
def world(factory):
    admin = _account(factory, UserType.SYSADMIN)
    with factory() as s:
        group = Group(name=f"g-{uuid.uuid4().hex[:8]}")
        s.add(group)
        s.commit()
        group_id = group.id
    application = create_app()
    application.dependency_overrides[get_current_user] = lambda: admin
    client = TestClient(application, raise_server_exceptions=False)
    client.cookies.set("medhub_csrf", "tok")
    client.headers["X-CSRF-Token"] = "tok"
    return client, group_id


def _members(factory, group_id: uuid.UUID) -> list[GroupMembership]:
    with factory() as s:
        return list(
            s.scalars(
                select(GroupMembership).where(
                    GroupMembership.group_id == group_id,
                    GroupMembership.source == MembershipSource.MANUAL,
                )
            )
        )


def _audit_rows(factory) -> list[AuditLog]:
    with factory() as s:
        return list(
            s.scalars(select(AuditLog).where(AuditLog.action == AuditAction.GROUP_MEMBER_ADD))
        )


def test_add_by_account_id(factory, world) -> None:
    client, group_id = world
    member = _account(factory, UserType.DOCTOR)
    resp = client.post(f"/api/v1/groups/{group_id}/members", json={"accountId": str(member.id)})
    assert resp.status_code == 204
    assert [m.account_id for m in _members(factory, group_id)] == [member.id]


def test_add_by_email_address(factory, world) -> None:
    client, group_id = world
    member = _account(factory, UserType.DOCTOR)
    resp = client.post(f"/api/v1/groups/{group_id}/members", json={"email": member.email})
    assert resp.status_code == 204
    assert [m.account_id for m in _members(factory, group_id)] == [member.id]


def test_add_by_email_address_normalised_like_login(factory, world) -> None:
    client, group_id = world
    member = _account(factory, UserType.DOCTOR, email="mixed.case@example.com")
    resp = client.post(
        f"/api/v1/groups/{group_id}/members", json={"email": "  Mixed.Case@Example.com "}
    )
    assert resp.status_code == 204
    assert [m.account_id for m in _members(factory, group_id)] == [member.id]


def test_unknown_email_address_is_404_with_a_clear_detail(factory, world) -> None:
    client, group_id = world
    resp = client.post(f"/api/v1/groups/{group_id}/members", json={"email": "nobody@example.com"})
    assert resp.status_code == 404
    body = resp.json()
    assert body["type"].endswith("/account-not-found")
    assert body["detail"] == "No account has this e-mail address."
    assert _members(factory, group_id) == []


def test_unknown_account_id_is_404(factory, world) -> None:
    client, group_id = world
    resp = client.post(f"/api/v1/groups/{group_id}/members", json={"accountId": str(uuid.uuid4())})
    assert resp.status_code == 404
    assert resp.json()["type"].endswith("/account-not-found")


@pytest.mark.parametrize("body", [{}, {"accountId": str(uuid.uuid4()), "email": "a@example.com"}])
def test_both_or_neither_field_is_422(factory, world, body) -> None:
    client, group_id = world
    resp = client.post(f"/api/v1/groups/{group_id}/members", json=body)
    assert resp.status_code == 422
    assert resp.headers["content-type"].startswith("application/problem+json")
    assert _members(factory, group_id) == []


def test_audit_row_has_the_account_id_and_no_address(factory, world, caplog) -> None:
    client, group_id = world
    member = _account(factory, UserType.DOCTOR, email="Probe.Person@example.com".lower())
    typed = "  PROBE.Person@Example.COM  "
    with caplog.at_level(logging.DEBUG):
        resp = client.post(f"/api/v1/groups/{group_id}/members", json={"email": typed})
    assert resp.status_code == 204
    rows = _audit_rows(factory)
    assert len(rows) == 1
    assert rows[0].target_id == f"{group_id}:{member.id}"
    stored = repr((rows[0].target_id, rows[0].target_type, rows[0].action)).lower()
    assert member.email not in stored
    assert member.email not in caplog.text.lower()


def test_authorisation_comes_before_the_422(factory, world) -> None:
    client, group_id = world
    doctor = _account(factory, UserType.DOCTOR)
    client.app.dependency_overrides[get_current_user] = lambda: doctor
    resp = client.post(f"/api/v1/groups/{group_id}/members", json={})
    assert resp.status_code == 403
    assert _members(factory, group_id) == []


def test_422_detail_fits_both_cases(factory, world) -> None:
    client, group_id = world
    resp = client.post(f"/api/v1/groups/{group_id}/members", json={})
    assert resp.status_code == 422
    assert resp.json()["detail"] == "Give an account id or an e-mail address, but not both."
