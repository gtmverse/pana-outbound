"""Shared body of the "re-create the event fields" endpoints (crm_fields)."""

from __future__ import annotations

from typing import Callable

from rest_framework import status
from rest_framework.response import Response

from apps.integrations.services import crm_fields


def provision_fields_response(
    auth,
    *,
    label: str,
    get_token: Callable,
    provision: Callable,
    hint: str,
) -> Response:
    """
    Re-run event field provisioning for a connected CRM and report what the
    CRM said. Existing fields are reused, never duplicated, so this is safe to
    call whenever fields were deleted or the connection lacked permission.
    """
    if auth is None:
        return Response({'error': f'{label} not connected'}, status=status.HTTP_400_BAD_REQUEST)

    access_token, token_err = get_token(auth)
    if token_err or not access_token:
        return Response(
            {'error': token_err or f'Could not get {label} access token'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    result = provision(auth, access_token)
    payload = crm_fields.provision_response(result)
    # Nothing created and nothing reused means the CRM refused to show or
    # create fields at all, which is the permission problem in the hint.
    if result.get('errors') and not result.get('created') and not result.get('reused'):
        payload['hint'] = hint
        return Response(payload, status=status.HTTP_400_BAD_REQUEST)
    return Response(payload, status=status.HTTP_200_OK)
