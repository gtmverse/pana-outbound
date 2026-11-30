import secrets

from django.utils import timezone
from rest_framework.authentication import BaseAuthentication
from rest_framework.exceptions import AuthenticationFailed, PermissionDenied

from apps.developers.services.tokens import lookup_access_token, touch_access_token
from apps.workspaces.models import WorkspaceMembership


class WorkspaceAccessTokenAuthentication(BaseAuthentication):
    """
    Authenticate workspace personal access tokens (pat_…).
    Returns (user, token_record). JWT auth handles normal Bearer tokens.
    """

    keyword = 'Bearer'

    def authenticate(self, request):
        auth_header = request.headers.get('Authorization') or ''
        if not auth_header.startswith(f'{self.keyword} '):
            return None

        raw = auth_header[len(self.keyword) + 1 :].strip()
        if not raw.startswith('pat_'):
            return None

        token = lookup_access_token(raw)
        if not token:
            raise AuthenticationFailed('Invalid or revoked access token.')

        if token.expires_at and token.expires_at <= timezone.now():
            raise AuthenticationFailed('Access token has expired.')

        if not WorkspaceMembership.objects.filter(
            workspace_id=token.workspace_id,
            user_id=token.created_by_id,
            is_active=True,
        ).exists():
            raise AuthenticationFailed('Access token owner is not an active workspace member.')

        workspace_id = None
        resolver = getattr(request, 'resolver_match', None)
        if resolver and getattr(resolver, 'kwargs', None):
            workspace_id = resolver.kwargs.get('workspace_id')
        if workspace_id and str(workspace_id) != str(token.workspace_id):
            raise PermissionDenied("Access token is not valid for this workspace.")

        touch_access_token(token)
        return token.created_by, token
