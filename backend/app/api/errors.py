"""RFC 7807 Problem Details error handling (TASK-026).

All HTTP errors returned by MedHub use application/problem+json with:
  type, title, status, detail, instance, errors[]
"""

from __future__ import annotations

import logging
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel

logger = logging.getLogger(__name__)

_BASE_URI = "https://medhub.example/errors/"


class ProblemDetail(BaseModel):
    field: str
    rule: str
    message: str


class ProblemError(Exception):
    """Base RFC 7807 problem error."""

    status: int = 500
    title: str = "Internal Server Error"
    type_slug: str = "internal-error"
    headers: dict[str, str] | None = None  # extra response headers, e.g. Retry-After

    def __init__(
        self,
        detail: str = "An unexpected error occurred.",
        *,
        errors: list[ProblemDetail] | None = None,
        instance: str | None = None,
    ) -> None:
        super().__init__(detail)
        self.detail = detail
        self.errors = errors or []
        self.instance = instance

    def to_dict(self, request: Request) -> dict[str, Any]:
        return {
            "type": f"{_BASE_URI}{self.type_slug}",
            "title": self.title,
            "status": self.status,
            "detail": self.detail,
            "instance": self.instance or str(request.url.path),
            "errors": [e.model_dump() for e in self.errors],
        }


class ValidationProblem(ProblemError):
    status = 400
    title = "Validation Error"
    type_slug = "validation-error"

    def __init__(
        self,
        detail: str = "Request validation failed.",
        *,
        errors: list[ProblemDetail] | None = None,
    ) -> None:
        super().__init__(detail, errors=errors)


class UnauthenticatedError(ProblemError):
    status = 401
    title = "Unauthenticated"
    type_slug = "unauthenticated"

    def __init__(self, detail: str = "Authentication is required.") -> None:
        super().__init__(detail)


class AuthorizationError(ProblemError):
    status = 403
    title = "Forbidden"
    type_slug = "forbidden"

    def __init__(self, detail: str = "You do not have permission to perform this action.") -> None:
        super().__init__(detail)


class NotFoundError(ProblemError):
    status = 404
    title = "Not Found"
    type_slug = "not-found"

    def __init__(self, detail: str = "The requested resource was not found.") -> None:
        super().__init__(detail)


class AccountNotFoundError(NotFoundError):
    """No account matches the id or e-mail address given (PRB-114)."""

    type_slug = "account-not-found"


class UnprocessableError(ProblemError):
    """The request is well-formed but its fields do not fit together (PRB-114)."""

    status = 422
    title = "Unprocessable Entity"
    type_slug = "unprocessable-entity"

    def __init__(self, detail: str = "The request could not be processed.") -> None:
        super().__init__(detail)


class ConflictError(ProblemError):
    status = 409
    title = "Conflict"
    type_slug = "conflict"

    def __init__(
        self,
        detail: str = "A conflict occurred with the current state of the resource.",
    ) -> None:
        super().__init__(detail)


class ConsentGrantNotActiveProblem(ProblemError):
    """The consent grant to revoke is no longer active (PRB-118). Nothing was changed."""

    status = 409
    title = "Conflict"
    type_slug = "consent-grant-not-active"

    def __init__(
        self,
        detail: str = "This consent grant is no longer active, so it was not revoked again. "
        "Reload the list to see who has access. Nothing was changed.",
    ) -> None:
        super().__init__(detail)


class LastActiveSystemAdministratorProblem(ProblemError):
    """The change would leave the installation with no active system administrator (SR-034 AC 9).

    Nothing was changed. The message names no account and no address.
    """

    status = 409
    title = "Conflict"
    type_slug = "last-active-system-administrator"

    def __init__(
        self,
        detail: str = "This is the only active system administrator. Activate or create another "
        "system administrator first. Nothing was changed.",
    ) -> None:
        super().__init__(
            detail,
            errors=[
                ProblemDetail(
                    field="account_id", rule="last-active-system-administrator", message=detail
                )
            ],
        )


class AccountNotDeactivatedProblem(ProblemError):
    """Reactivation was asked for an account that is not DEACTIVATED (SR-034 AC 4, PRB-115).

    Nothing was changed. The message names no account and no address.
    """

    status = 409
    title = "Conflict"
    type_slug = "account-not-deactivated"

    def __init__(
        self,
        detail: str = "Only a deactivated account can be reactivated. Nothing was changed.",
    ) -> None:
        super().__init__(
            detail,
            errors=[
                ProblemDetail(field="account_id", rule="account-not-deactivated", message=detail)
            ],
        )


class AccountNotActiveProblem(ProblemError):
    """Deactivation was asked for an account that is not ACTIVE (SR-034 AC 1, PRB-115).

    Nothing was changed. The message names no account and no address.
    """

    status = 409
    title = "Conflict"
    type_slug = "account-not-active"

    def __init__(
        self,
        detail: str = "Only an active account can be deactivated. Nothing was changed.",
    ) -> None:
        super().__init__(
            detail,
            errors=[ProblemDetail(field="account_id", rule="account-not-active", message=detail)],
        )


class RateLimitedError(ProblemError):
    status = 429
    title = "Too Many Requests"
    type_slug = "rate-limited"

    def __init__(
        self,
        detail: str = "Too many requests. Please try again later.",
        *,
        retry_after: int | None = None,
    ) -> None:
        super().__init__(detail)
        if retry_after is not None:
            self.headers = {"Retry-After": str(retry_after)}


class AttachmentIntegrityError(ProblemError):
    """The object store returned bytes that do not match the checksum stored at upload."""

    status = 502
    title = "Bad Gateway"
    type_slug = "attachment-integrity-failure"

    def __init__(self, detail: str = "The stored attachment failed its integrity check.") -> None:
        super().__init__(detail)


class SessionCapContentionProblem(ProblemError):
    """The concurrent-session cap could not be applied; the client may retry at once."""

    status = 503
    title = "Service Unavailable"
    type_slug = "session-cap-contention"
    headers = {"Retry-After": "1"}

    def __init__(self, detail: str = "Sign-in is busy. Please try again.") -> None:
        super().__init__(detail)


class ErasureNotificationUnavailableProblem(ProblemError):
    """The retrieval-code e-mail could not be queued: the erasure was rolled back (SR-024 AC 6).

    The message names neither the address nor the code.
    """

    status = 503
    title = "Service Unavailable"
    type_slug = "erasure-notification-unavailable"
    headers = {"Retry-After": "30"}

    def __init__(
        self,
        detail: str = "The erasure could not be completed because the retrieval code could not "
        "be sent. Nothing was changed; please try again.",
    ) -> None:
        super().__init__(detail)


class UploadStorageUnavailableProblem(ProblemError):
    """The upload body could not be spooled to the API container's scratch space (PRB-092).

    Retryable: the scratch space frees as concurrent uploads end. Nothing was stored.
    """

    status = 503
    title = "Service Unavailable"
    type_slug = "upload-storage-unavailable"
    headers = {"Retry-After": "30"}

    def __init__(
        self,
        detail: str = "The server could not receive the file because its temporary storage is "
        "unavailable. Nothing was saved; please try again later.",
    ) -> None:
        super().__init__(detail)


def _problem_response(
    problem: dict[str, Any], status: int, headers: dict[str, str] | None = None
) -> JSONResponse:
    return JSONResponse(
        content=problem,
        status_code=status,
        media_type="application/problem+json",
        headers=headers,
    )


def register_error_handlers(app: FastAPI) -> None:
    """Register all RFC 7807 error handlers on the FastAPI app."""

    @app.exception_handler(ProblemError)
    async def problem_error_handler(request: Request, exc: ProblemError) -> JSONResponse:
        return _problem_response(exc.to_dict(request), exc.status, exc.headers)

    @app.exception_handler(RequestValidationError)
    async def validation_error_handler(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        errors = []
        for err in exc.errors():
            loc = err.get("loc", ())
            field = ".".join(str(p) for p in loc if p != "body")
            errors.append(
                ProblemDetail(
                    field=field or "unknown",
                    rule=err.get("type", "invalid"),
                    message=err.get("msg", "Invalid value"),
                ).model_dump()
            )
        problem = {
            "type": f"{_BASE_URI}validation-error",
            "title": "Validation Error",
            "status": 400,
            "detail": "Request validation failed.",
            "instance": str(request.url.path),
            "errors": errors,
        }
        return _problem_response(problem, 400)

    @app.exception_handler(Exception)
    async def generic_error_handler(request: Request, exc: Exception) -> JSONResponse:
        # SR-043 AC 4: log the matched route's template, never the raw path (it can carry a
        # credential such as an activation token).
        route = request.scope.get("route")
        path = getattr(route, "path", None) or "<unmatched>"
        logger.exception("Unhandled exception for %s %s", request.method, path)
        problem = {
            "type": f"{_BASE_URI}internal-error",
            "title": "Internal Server Error",
            "status": 500,
            "detail": "An unexpected error occurred.",
            "instance": str(request.url.path),
            "errors": [],
        }
        return _problem_response(problem, 500)
