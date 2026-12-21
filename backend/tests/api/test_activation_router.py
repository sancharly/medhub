"""Tests for activation endpoints (TASK-061)."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from app.db.models.account import Account, AccountStatus, UserType
from app.main import create_app


def _make_account(status: AccountStatus = AccountStatus.INACTIVE) -> Account:
    acct = MagicMock(spec=Account)
    acct.id = uuid.uuid4()
    acct.email = "user@example.com"
    acct.user_type = UserType.PATIENT
    acct.status = status
    acct.activation_token_hash = "abc123"
    acct.activation_token_expires_at = datetime.now(UTC) + timedelta(hours=24)
    return acct


@pytest.fixture()
def app():
    return create_app()


@pytest.fixture()
def client(app):
    return TestClient(app, raise_server_exceptions=False)


class TestValidateToken:
    def test_valid_token_returns_valid_true(self, client):
        account = _make_account()
        token_hash = __import__("hashlib").sha256(b"valid-token").hexdigest()
        account.activation_token_hash = token_hash

        with patch(
            "app.db.repositories.account_repo.AccountRepository.get_by_activation_token_hash",
            return_value=account,
        ):
            resp = client.get("/api/v1/activation/valid-token")

        assert resp.status_code == 200
        data = resp.json()
        assert data["valid"] is True
        assert data["accountId"] == str(account.id)

    def test_unknown_token_returns_valid_false(self, client):
        with patch(
            "app.db.repositories.account_repo.AccountRepository.get_by_activation_token_hash",
            return_value=None,
        ):
            resp = client.get("/api/v1/activation/unknown-token")

        assert resp.status_code == 200
        assert resp.json()["valid"] is False

    def test_expired_token_returns_valid_false(self, client):
        account = _make_account()
        token_hash = __import__("hashlib").sha256(b"expired-token").hexdigest()
        account.activation_token_hash = token_hash
        account.activation_token_expires_at = datetime.now(UTC) - timedelta(hours=1)

        with patch(
            "app.db.repositories.account_repo.AccountRepository.get_by_activation_token_hash",
            return_value=account,
        ):
            resp = client.get("/api/v1/activation/expired-token")

        assert resp.status_code == 200
        assert resp.json()["valid"] is False

    def test_used_token_returns_valid_false(self, client):
        # a used token has no hash on any account, so the lookup finds nothing
        with patch(
            "app.db.repositories.account_repo.AccountRepository.get_by_activation_token_hash",
            return_value=None,
        ) as lookup:
            resp = client.get("/api/v1/activation/used-token")

        lookup.assert_called_once()
        assert resp.status_code == 200
        assert resp.json() == {"valid": False, "accountId": None}

    def test_account_with_another_hash_returns_valid_false(self, client):
        account = _make_account()  # hash "abc123" is not the hash of this token

        with patch(
            "app.db.repositories.account_repo.AccountRepository.get_by_activation_token_hash",
            return_value=account,
        ):
            resp = client.get("/api/v1/activation/other-token")

        assert resp.status_code == 200
        assert resp.json()["valid"] is False


class TestActivateAccount:
    def test_activate_returns_204(self, client):
        account_id = uuid.uuid4()
        with patch("app.identity.activation.ActivationService.activate", return_value=MagicMock()):
            resp = client.post(
                "/api/v1/activation/valid-token",
                json={
                    "accountId": str(account_id),
                    "password": "NewPassword123!",
                    "confirmPassword": "NewPassword123!",
                },
            )

        assert resp.status_code == 204

    def test_activate_password_mismatch_returns_400(self, client):
        account_id = uuid.uuid4()
        resp = client.post(
            "/api/v1/activation/valid-token",
            json={
                "accountId": str(account_id),
                "password": "NewPassword123!",
                "confirmPassword": "DifferentPassword!",
            },
        )
        assert resp.status_code == 400
        assert resp.headers["content-type"].startswith("application/problem+json")

    def test_activate_missing_confirm_password_returns_error(self, client):
        account_id = uuid.uuid4()
        resp = client.post(
            "/api/v1/activation/valid-token",
            json={"accountId": str(account_id), "password": "NewPassword123!"},
        )
        assert resp.status_code in (400, 422)

    def test_activate_invalid_token_returns_401(self, client):
        from app.api.errors import UnauthenticatedError

        account_id = uuid.uuid4()
        with patch(
            "app.identity.activation.ActivationService.activate",
            side_effect=UnauthenticatedError("Invalid or expired activation token."),
        ):
            resp = client.post(
                "/api/v1/activation/bad-token",
                json={
                    "accountId": str(account_id),
                    "password": "NewPassword123!",
                    "confirmPassword": "NewPassword123!",
                },
            )

        assert resp.status_code == 401
