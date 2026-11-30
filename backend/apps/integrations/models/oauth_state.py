import uuid
from django.db import models
from django.utils import timezone
from django.conf import settings


class OAuthState(models.Model):
    """Temporary storage for OAuth state during authorization flow."""
    
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    state = models.CharField(max_length=255, unique=True, db_index=True)
    user_id = models.UUIDField()
    redirect_uri = models.URLField()
    provider = models.CharField(max_length=50, default='calendly')
    # Where to send the user after OAuth success (e.g. https://app.example.com). If set, used instead of APP_DOMAIN.
    app_domain = models.URLField(blank=True, null=True, max_length=500)
    # Workspace the integration should attach to (Calendly); must match active route workspace.
    workspace_id = models.UUIDField(blank=True, null=True)
    
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField()
    
    class Meta:
        db_table = 'oauth_states'
        indexes = [
            models.Index(fields=['state']),
            models.Index(fields=['expires_at']),
        ]
    
    def __str__(self):
        return f"OAuth State: {self.state[:20]}..."
    
    @classmethod
    def create_state(
        cls,
        state,
        user_id,
        redirect_uri,
        provider='calendly',
        expires_in=600,
        app_domain=None,
        workspace_id=None,
    ):
        """Create a new OAuth state record. app_domain: full URL to return to (can include path)."""
        expires_at = timezone.now() + timezone.timedelta(seconds=expires_in)
        return cls.objects.create(
            state=state,
            user_id=user_id,
            redirect_uri=redirect_uri,
            provider=provider,
            app_domain=(app_domain or '').strip() or None,
            workspace_id=workspace_id,
            expires_at=expires_at,
        )
    
    @classmethod
    def get_and_delete(cls, state):
        """Get state and delete it (one-time use). Returns (user_id, redirect_uri, app_domain, workspace_id)."""
        try:
            oauth_state = cls.objects.get(state=state, expires_at__gt=timezone.now())
            user_id = oauth_state.user_id
            redirect_uri = oauth_state.redirect_uri
            app_domain = oauth_state.app_domain
            workspace_id = oauth_state.workspace_id
            oauth_state.delete()  # One-time use
            return user_id, redirect_uri, app_domain, workspace_id
        except cls.DoesNotExist:
            return None, None, None, None
    
    @classmethod
    def cleanup_expired(cls):
        """Delete expired states."""
        cls.objects.filter(expires_at__lt=timezone.now()).delete()

