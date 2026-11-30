import uuid

from django.db import models


class WhatsAppSuppression(models.Model):
    """A phone number that must not be messaged, across every workspace.

    Deliberately not workspace-scoped. `Lead.whatsapp_opt_out` already records
    consent per workspace, and that is the right shape when each customer sends
    from their own WhatsApp Business number. Today they do not: every workspace
    sends from one platform number, so a person who replies STOP to workspace A
    and then gets a campaign from workspace B sees it arrive from the number they
    just told to stop. They have no concept of "workspace" — they see one number,
    so one number needs one answer.

    Keyed on the number in Meta's wire format (digits, no plus), because that is
    the only identity a WhatsApp message is addressed to. The same person can
    exist as several Lead rows across workspaces; the handset is what they share.

    When per-workspace numbers land this should be revisited: suppression can go
    back to being per-sender, because the sender is no longer shared.
    """

    class Reason(models.TextChoices):
        STOP_KEYWORD = 'stop_keyword', 'Replied with a stop keyword'
        BLOCKED = 'blocked', 'Blocked the business'
        MANUAL = 'manual', 'Added by staff'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    phone = models.CharField(
        max_length=32,
        unique=True,
        db_index=True,
        help_text="Meta wire format — digits only, no leading plus.",
    )
    reason = models.CharField(
        max_length=32,
        choices=Reason.choices,
        default=Reason.STOP_KEYWORD,
    )
    # What they actually typed. "STOP" and "please stop messaging me" both
    # suppress, and knowing which arrived matters when someone disputes it.
    original_text = models.CharField(max_length=500, blank=True, default='')
    # Where the request came in. Suppression applies everywhere regardless —
    # this is for answering "who was messaging them when they asked us to stop".
    source_workspace = models.ForeignKey(
        'workspaces.Workspace',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='whatsapp_suppressions',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    # Set when the person opts back in. Kept rather than deleted so the record of
    # having asked to stop survives — that is the part worth being able to prove.
    released_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'whatsapp_suppressions'
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['phone', 'released_at'], name='wa_supp_phone_active_idx'),
        ]

    def __str__(self):
        state = 'released' if self.released_at else 'active'
        return f'{self.phone} ({state})'
