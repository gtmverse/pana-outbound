"""Structured error codes and messages for workspace invitation flows."""

from __future__ import annotations

import uuid

from rest_framework import status
from rest_framework.response import Response


class InviteErrorCode:
    TOKEN_REQUIRED = "INVITE_TOKEN_REQUIRED"
    NOT_FOUND = "INVITE_NOT_FOUND"
    ALREADY_USED = "INVITE_ALREADY_USED"
    ALREADY_MEMBER = "INVITE_ALREADY_MEMBER"
    EMAIL_MISMATCH = "INVITE_EMAIL_MISMATCH"
    NO_EMAIL = "INVITE_NO_EMAIL"
    USER_ALREADY_EXISTS = "USER_ALREADY_EXISTS"
    WORKSPACE_SCHEDULED_FOR_DELETION = "WORKSPACE_SCHEDULED_FOR_DELETION"
    SEAT_LIMIT_REACHED = "INVITE_SEAT_LIMIT_REACHED"


def invite_error_response(
    *,
    code: str,
    error: str,
    http_status: int,
    **extra,
) -> Response:
    payload = {"error": error, "code": code, **extra}
    return Response(payload, status=http_status)


def invite_token_required_response() -> Response:
    return invite_error_response(
        code=InviteErrorCode.TOKEN_REQUIRED,
        error="Invitation token is required.",
        http_status=status.HTTP_400_BAD_REQUEST,
    )


def invite_not_found_response() -> Response:
    return invite_error_response(
        code=InviteErrorCode.NOT_FOUND,
        error=(
            "This invitation link isn't valid or has expired. "
            "Ask your workspace admin to send a new invite."
        ),
        http_status=status.HTTP_404_NOT_FOUND,
    )


def invite_already_used_response() -> Response:
    return invite_error_response(
        code=InviteErrorCode.ALREADY_USED,
        error=(
            "This invitation has already been accepted or is no longer valid. "
            "Sign in to open your workspace from the dashboard."
        ),
        http_status=status.HTTP_404_NOT_FOUND,
    )


def invite_already_member_response(*, workspace_id: str | None = None) -> Response:
    extra = {}
    if workspace_id:
        extra["workspace_id"] = workspace_id
    return invite_error_response(
        code=InviteErrorCode.ALREADY_MEMBER,
        error="You are already a member of this workspace.",
        http_status=status.HTTP_400_BAD_REQUEST,
        **extra,
    )


def invite_email_mismatch_response(*, invited_email: str) -> Response:
    return invite_error_response(
        code=InviteErrorCode.EMAIL_MISMATCH,
        error="This invitation was sent to a different email address.",
        http_status=status.HTTP_403_FORBIDDEN,
        invited_email=invited_email,
    )


def invite_seat_limit_response(
    *,
    limit: int | None = None,
    used: int | None = None,
) -> Response:
    extra = {}
    if limit is not None:
        extra["limit"] = limit
    if used is not None:
        extra["used"] = used
    return invite_error_response(
        code=InviteErrorCode.SEAT_LIMIT_REACHED,
        error=(
            "This workspace has no seats left on its current plan. "
            "Ask an admin to upgrade the plan or free up a seat, "
            "then open your invitation link again."
        ),
        http_status=status.HTTP_403_FORBIDDEN,
        **extra,
    )


def workspace_scheduled_for_deletion_response() -> Response:
    return invite_error_response(
        code=InviteErrorCode.WORKSPACE_SCHEDULED_FOR_DELETION,
        error="This workspace is no longer accepting new members.",
        http_status=status.HTTP_400_BAD_REQUEST,
    )


def parse_invite_token(raw) -> uuid.UUID | None:
    """Return a UUID for invite lookups, or None when the token is missing/invalid."""
    if raw is None:
        return None
    value = str(raw).strip()
    if not value:
        return None
    try:
        return uuid.UUID(value)
    except (ValueError, AttributeError, TypeError):
        return None
