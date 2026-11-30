"""Shared OAuth callback state validation for integration connect flows."""

from __future__ import annotations

from dataclasses import dataclass

from apps.integrations.models import OAuthState


@dataclass(frozen=True)
class OAuthCallbackContext:
    redirect_uri: str
    app_domain: str | None
    workspace_id: str | None


class OAuthCallbackError(Exception):
    def __init__(self, message: str, status_code: int = 400):
        self.message = message
        self.status_code = status_code
        super().__init__(message)


def consume_oauth_state(
    state: str,
    user,
    *,
    workspace_id=None,
    redirect_uri: str | None = None,
) -> OAuthCallbackContext:
    """
    Validate and consume a one-time OAuth state record.

    Raises OAuthCallbackError on invalid state, user mismatch, or workspace mismatch.
    """
    state = (state or "").strip()
    if not state:
        raise OAuthCallbackError("state is required", status_code=400)

    stored_user_id, stored_redirect_uri, app_domain, stored_workspace_id = OAuthState.get_and_delete(
        state
    )
    if stored_user_id is None:
        raise OAuthCallbackError("Invalid or expired state", status_code=400)

    if str(user.id) != str(stored_user_id):
        raise OAuthCallbackError("User mismatch", status_code=403)

    if workspace_id is not None and stored_workspace_id:
        if str(stored_workspace_id) != str(workspace_id):
            raise OAuthCallbackError("Workspace mismatch", status_code=403)

    effective_redirect = (redirect_uri or "").strip() or stored_redirect_uri
    if not effective_redirect:
        raise OAuthCallbackError("redirect_uri is required", status_code=400)

    return OAuthCallbackContext(
        redirect_uri=effective_redirect,
        app_domain=app_domain,
        workspace_id=str(stored_workspace_id) if stored_workspace_id else None,
    )
