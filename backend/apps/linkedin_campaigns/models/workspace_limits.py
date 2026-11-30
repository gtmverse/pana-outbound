import uuid

from django.db import models

from apps.workspaces.models import Workspace

#: Per-action daily caps a workspace can configure, with the values used until
#: someone saves their own. Keep in sync with the LinkedInConnection field defaults.
DEFAULT_DAILY_LIMITS: dict[str, int] = {
    'message_daily_limit': 40,
    'connection_request_daily_limit': 30,
    'inmail_daily_limit': 20,
    'daily_send_limit': 50,
}


class LinkedInWorkspaceLimits(models.Model):
    """Workspace-wide outreach caps that outlive any individual LinkedIn account.

    The caps the sequence engine enforces live on LinkedInConnection, so without
    this record the configured limits disappear with the accounts that carried
    them: disconnect every account, connect a new one, and it comes up on the
    model defaults instead of the numbers the workspace chose.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.OneToOneField(
        Workspace,
        on_delete=models.CASCADE,
        related_name='linkedin_workspace_limits',
    )
    message_daily_limit = models.PositiveIntegerField(
        default=DEFAULT_DAILY_LIMITS['message_daily_limit'],
        help_text='Direct message sends allowed per day, per account.',
    )
    connection_request_daily_limit = models.PositiveIntegerField(
        default=DEFAULT_DAILY_LIMITS['connection_request_daily_limit'],
        help_text='Connection requests allowed per day, per account.',
    )
    inmail_daily_limit = models.PositiveIntegerField(
        default=DEFAULT_DAILY_LIMITS['inmail_daily_limit'],
        help_text='InMail sends allowed per day, per account.',
    )
    daily_send_limit = models.PositiveIntegerField(
        default=DEFAULT_DAILY_LIMITS['daily_send_limit'],
        help_text='Fallback daily cap for action types with no dedicated limit.',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'linkedin_workspace_limits'

    def __str__(self):
        return f'{self.workspace_id} — {self.message_daily_limit}/{self.connection_request_daily_limit}/{self.inmail_daily_limit}'

    def as_dict(self) -> dict[str, int]:
        return {field: getattr(self, field) for field in DEFAULT_DAILY_LIMITS}


def get_workspace_daily_limits(workspace_id) -> dict[str, int]:
    """Effective per-action caps for a workspace: saved values, else the defaults."""
    record = LinkedInWorkspaceLimits.objects.filter(workspace_id=workspace_id).first()
    if record is None:
        return dict(DEFAULT_DAILY_LIMITS)
    return record.as_dict()


def save_workspace_daily_limits(workspace_id, limits: dict[str, int]) -> dict[str, int]:
    """Persist the caps a workspace configured. Returns the full effective set.

    Only the supplied fields change; anything omitted keeps its current value, so
    a partial save never silently resets the other caps to their defaults.
    """
    clean = {k: v for k, v in (limits or {}).items() if k in DEFAULT_DAILY_LIMITS}
    record, _created = LinkedInWorkspaceLimits.objects.update_or_create(
        workspace_id=workspace_id,
        defaults=clean,
    )
    return record.as_dict()
