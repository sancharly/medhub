"""Tests for DICOM studies endpoint (TASK-073)."""

from __future__ import annotations

import uuid
from collections.abc import Iterator
from unittest.mock import MagicMock, patch

import pytest
from dicom_viewer.manifest import DICOMViewerManifest
from dicom_viewer.router import build_router
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.deps import get_current_user, get_platform_services
from app.api.errors import AuthorizationError, register_error_handlers
from app.audit.actions import AuditAction
from app.audit.service import AuditService
from app.db.models.account import Account, AccountStatus, UserType
from app.db.models.audit import AuditOutcome
from app.db.repositories.session import get_db
from app.modules.platform_services import PlatformServices
from app.modules.router_registry import RouterRegistry


def _make_account(user_type: UserType = UserType.DOCTOR) -> Account:
    acct = MagicMock(spec=Account)
    acct.id = uuid.uuid4()
    acct.user_type = user_type
    acct.status = AccountStatus.ACTIVE
    return acct


def _build_app_with_dicom(
    attachment_bytes: bytes = b"DICOM_DATA",
    content_type: str = "application/dicom",
    raise_authz: bool = False,
) -> tuple[FastAPI, MagicMock, Account]:
    app = FastAPI()
    register_error_handlers(app)

    actor = _make_account()

    mock_attachments = MagicMock()
    if raise_authz:
        mock_attachments.open.side_effect = AuthorizationError("Forbidden")
    else:
        mock_attachments.open.return_value = (attachment_bytes, content_type, "test.dcm")

    mock_audit = MagicMock()
    services = PlatformServices(
        authorization=MagicMock(),
        clinical=MagicMock(),
        attachments=mock_attachments,
        audit=mock_audit,
    )

    router = build_router()
    app.include_router(router, prefix="/studies-test")

    app.dependency_overrides[get_current_user] = lambda: actor
    app.dependency_overrides[get_platform_services] = lambda: services
    return app, mock_audit, actor


class TestDICOMManifest:
    def test_manifest_has_correct_module_key(self) -> None:
        m = DICOMViewerManifest()
        assert m.module_key == "dicom-viewer"

    def test_manifest_name_and_version(self) -> None:
        m = DICOMViewerManifest()
        assert m.name == "DICOM Viewer"
        assert m.version == "0.1.0"

    def test_manifest_required_permissions(self) -> None:
        m = DICOMViewerManifest()
        assert "clinical:read" in m.required_permissions

    def test_manifest_register_mounts_router(self) -> None:
        m = DICOMViewerManifest()
        mock_registry = MagicMock()
        mock_services = MagicMock()
        m.register(mock_registry, mock_services)
        assert mock_registry.mount.called
        assert mock_registry.mount.call_args[0][0] == "dicom-viewer"


class TestDICOMStudiesEndpoint:
    def test_authorized_returns_dicom_bytes(self) -> None:
        dicom_bytes = b"DICOM_BYTES_HERE"
        app, mock_audit, actor = _build_app_with_dicom(attachment_bytes=dicom_bytes)
        client = TestClient(app, raise_server_exceptions=False)
        attachment_id = uuid.uuid4()
        resp = client.get(f"/studies-test/studies/{attachment_id}")
        assert resp.status_code == 200
        assert resp.content == dicom_bytes
        assert resp.headers["content-type"] == "application/dicom"

    def test_authorized_returns_bytes_from_attachments_service(self) -> None:
        expected = b"SPECIFIC_DICOM"
        app, mock_audit, actor = _build_app_with_dicom(attachment_bytes=expected)
        client = TestClient(app, raise_server_exceptions=False)
        attachment_id = uuid.uuid4()
        resp = client.get(f"/studies-test/studies/{attachment_id}")
        assert resp.content == expected

    def test_enabled_but_unauthorized_returns_403(self) -> None:
        app, _, _ = _build_app_with_dicom(raise_authz=True)
        client = TestClient(app, raise_server_exceptions=False)
        attachment_id = uuid.uuid4()
        resp = client.get(f"/studies-test/studies/{attachment_id}")
        assert resp.status_code == 403

    def test_audit_emitted_on_authorization_failure(self) -> None:
        """PHI denial is audited even when attachments.open raises AuthorizationError."""
        app, mock_audit, actor = _build_app_with_dicom(raise_authz=True)
        client = TestClient(app, raise_server_exceptions=False)
        attachment_id = uuid.uuid4()
        client.get(f"/studies-test/studies/{attachment_id}")
        mock_audit.record.assert_called_once()
        call_kwargs = mock_audit.record.call_args.kwargs
        assert call_kwargs["action"] == AuditAction.DICOM_STUDY_READ
        assert call_kwargs["outcome"] == AuditOutcome.FAILURE

    def test_non_dicom_attachment_returns_400(self) -> None:
        app, _, _ = _build_app_with_dicom(
            attachment_bytes=b"PDF_DATA", content_type="application/pdf"
        )
        client = TestClient(app, raise_server_exceptions=False)
        attachment_id = uuid.uuid4()
        resp = client.get(f"/studies-test/studies/{attachment_id}")
        assert resp.status_code == 400

    def test_audit_event_emitted_on_success(self) -> None:
        app, mock_audit, actor = _build_app_with_dicom()
        client = TestClient(app, raise_server_exceptions=False)
        attachment_id = uuid.uuid4()
        client.get(f"/studies-test/studies/{attachment_id}")
        mock_audit.record.assert_called_once()
        call_kwargs = mock_audit.record.call_args.kwargs
        assert call_kwargs["action"] == AuditAction.DICOM_STUDY_READ
        assert call_kwargs["outcome"] == AuditOutcome.SUCCESS

    def test_frame_query_param_extracts_frame(self) -> None:
        """Frame extraction is attempted when ?frame=0 is passed."""
        mock_frame_bytes = b"FRAME_BYTES"

        patch_path = "dicom_viewer.router.stream_dicom"
        with patch(patch_path, return_value=mock_frame_bytes) as mock_stream:
            app, mock_audit, actor = _build_app_with_dicom()
            client = TestClient(app, raise_server_exceptions=False)
            attachment_id = uuid.uuid4()
            client.get(f"/studies-test/studies/{attachment_id}?frame=0")
            mock_stream.assert_called_once_with(b"DICOM_DATA", 0)

    def test_ct_modality_streams_successfully(self) -> None:
        """CT DICOM data streams without error when stream_dicom is mocked."""
        with patch("dicom_viewer.router.stream_dicom", return_value=b"CT_DATA"):
            app, _, _ = _build_app_with_dicom(attachment_bytes=b"CT_RAW")
            client = TestClient(app, raise_server_exceptions=False)
            attachment_id = uuid.uuid4()
            resp = client.get(f"/studies-test/studies/{attachment_id}")
        assert resp.status_code == 200

    def test_mri_modality_streams_successfully(self) -> None:
        with patch("dicom_viewer.router.stream_dicom", return_value=b"MRI_DATA"):
            app, _, _ = _build_app_with_dicom(attachment_bytes=b"MRI_RAW")
            client = TestClient(app, raise_server_exceptions=False)
            attachment_id = uuid.uuid4()
            resp = client.get(f"/studies-test/studies/{attachment_id}")
        assert resp.status_code == 200

    def test_xr_modality_streams_successfully(self) -> None:
        with patch("dicom_viewer.router.stream_dicom", return_value=b"XR_DATA"):
            app, _, _ = _build_app_with_dicom(attachment_bytes=b"XR_RAW")
            client = TestClient(app, raise_server_exceptions=False)
            attachment_id = uuid.uuid4()
            resp = client.get(f"/studies-test/studies/{attachment_id}")
        assert resp.status_code == 200


def _fake_db() -> Iterator[MagicMock]:
    yield MagicMock()


class TestModuleGateOnStudiesRoute:
    """SR-017 AC 5 with SR-015 AC 4: the real ModuleAccessGuard and the real mount path."""

    @staticmethod
    def _gated_app() -> tuple[FastAPI, MagicMock]:
        app = FastAPI()
        register_error_handlers(app)
        attachments = MagicMock()
        attachments.open.return_value = (b"DICOM_DATA", "application/dicom", "t.dcm")
        services = PlatformServices(
            authorization=MagicMock(),
            clinical=MagicMock(),
            attachments=attachments,
            audit=MagicMock(),
        )
        DICOMViewerManifest().register(RouterRegistry(app), services)
        app.dependency_overrides[get_current_user] = _make_account
        app.dependency_overrides[get_platform_services] = lambda: services
        app.dependency_overrides[get_db] = _fake_db
        return app, attachments

    @pytest.mark.parametrize("enabled_keys", [[], ["some-other-module"]])
    def test_module_disabled_for_every_group_returns_403_and_no_bytes(
        self, enabled_keys: list[str]
    ) -> None:
        app, attachments = self._gated_app()
        with (
            patch.object(AuditService, "record") as record,
            patch(
                "app.db.repositories.group_repo.GroupRepository.memberships_for_account",
                return_value=[MagicMock(group_id=uuid.uuid4())],
            ),
            patch(
                "app.db.repositories.module_repo.ModuleRepository.enabled_module_keys_for_groups",
                return_value=enabled_keys,
            ),
        ):
            resp = TestClient(app, raise_server_exceptions=False).get(
                f"/api/v1/modules/dicom-viewer/studies/{uuid.uuid4()}"
            )
        assert resp.status_code == 403
        assert b"DICOM_DATA" not in resp.content
        attachments.open.assert_not_called()
        record.assert_called_once()
        assert record.call_args.kwargs["action"] == AuditAction.AUTHZ_DENIED

    def test_module_enabled_for_a_group_returns_the_bytes(self) -> None:
        app, attachments = self._gated_app()
        with (
            patch.object(AuditService, "record"),
            patch(
                "app.db.repositories.group_repo.GroupRepository.memberships_for_account",
                return_value=[MagicMock(group_id=uuid.uuid4())],
            ),
            patch(
                "app.db.repositories.module_repo.ModuleRepository.enabled_module_keys_for_groups",
                return_value=["dicom-viewer"],
            ),
        ):
            resp = TestClient(app, raise_server_exceptions=False).get(
                f"/api/v1/modules/dicom-viewer/studies/{uuid.uuid4()}"
            )
        assert resp.status_code == 200
        assert resp.content == b"DICOM_DATA"
        attachments.open.assert_called_once()


class TestSubstitutedDicomObject:
    def test_substituted_dicom_object_is_refused_with_502(self) -> None:
        """TC-007.8: a DICOM attachment whose stored bytes were substituted is not served."""
        import hashlib  # noqa: PLC0415

        from app.attachments.service import AttachmentService  # noqa: PLC0415
        from app.audit.service import AuditService  # noqa: PLC0415
        from app.authz.service import AuthorizationService  # noqa: PLC0415
        from app.db.models.attachment import Attachment  # noqa: PLC0415

        app = FastAPI()
        register_error_handlers(app)
        actor = _make_account()

        attachment = Attachment(
            id=uuid.uuid4(),
            clinical_entry_id=uuid.uuid4(),
            patient_id=uuid.uuid4(),
            filename="study.dcm",
            content_type="application/dicom",
            size=8,
            storage_key="attachments/study.dcm",
            checksum=hashlib.sha256(b"ORIGINAL_DICOM").hexdigest(),
        )
        repo = MagicMock()
        repo.get.return_value = attachment
        storage = MagicMock()
        storage.get_object.return_value = b"PLANTED_DICOM"
        audit_repo = MagicMock()
        audit = AuditService(audit_repo)
        real_attachments = AttachmentService(
            repo, MagicMock(), audit, MagicMock(spec=AuthorizationService), storage
        )
        services = PlatformServices(
            authorization=MagicMock(),
            clinical=MagicMock(),
            attachments=real_attachments,
            audit=audit,
        )
        app.include_router(build_router(), prefix="/studies-test")
        app.dependency_overrides[get_current_user] = lambda: actor
        app.dependency_overrides[get_platform_services] = lambda: services

        with patch("dicom_viewer.router.stream_dicom") as mock_stream:
            resp = TestClient(app).get(f"/studies-test/studies/{attachment.id}")

        assert resp.status_code == 502
        assert resp.json()["type"].endswith("/attachment-integrity-failure")
        assert b"PLANTED_DICOM" not in resp.content
        mock_stream.assert_not_called()
        logged = audit_repo.add_independent.call_args.args[0]
        assert logged.outcome == AuditOutcome.FAILURE
        assert logged.action == AuditAction.ATTACHMENT_ACCESS
        assert logged.actor_id == actor.id
        assert logged.target_id == str(attachment.id)
