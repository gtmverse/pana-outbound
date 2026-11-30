import uuid
from datetime import date

from django.db import models
from django.db.models import F

from apps.workspaces.models import Workspace
from .connection import LinkedInConnection
from .sequence import LinkedInSequence


class LinkedInDailyUsage(models.Model):
    """Atomic daily usage counter — one row per (workspace, connection, sequence, date, action_type).

    Written atomically using F() to prevent concurrent Celery workers from double-counting.
    Only records provider-confirmed successful sends.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        Workspace,
        on_delete=models.CASCADE,
        related_name='linkedin_daily_usage',
    )
    connection = models.ForeignKey(
        LinkedInConnection,
        on_delete=models.CASCADE,
        related_name='daily_usage',
    )
    sequence = models.ForeignKey(
        LinkedInSequence,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='daily_usage',
    )
    usage_date = models.DateField(db_index=True)
    action_type = models.CharField(
        max_length=64,
        db_index=True,
        help_text='e.g. check_connection, connection_request, direct_message, inmail',
    )
    send_count = models.PositiveIntegerField(default=0)

    class Meta:
        db_table = 'linkedin_daily_usage'
        indexes = [
            models.Index(fields=['connection', 'usage_date'], name='li_du_conn_date_idx'),
            models.Index(fields=['sequence', 'usage_date'], name='li_du_seq_date_idx'),
            models.Index(
                fields=['connection', 'action_type', 'usage_date'],
                name='li_du_conn_action_date_idx',
            ),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=['connection', 'sequence', 'usage_date', 'action_type'],
                condition=models.Q(sequence__isnull=False),
                name='unique_li_du_conn_seq_date_action',
            ),
        ]

    def __str__(self):
        return f'{self.connection_id} | {self.action_type} | {self.usage_date} | {self.send_count}'


def record_daily_usage(
    *,
    workspace_id,
    connection_id,
    action_type: str,
    usage_date: 'date | None' = None,
    sequence_id=None,
) -> None:
    """Atomically increment the daily usage counter. Call AFTER provider confirms success."""
    today = usage_date or date.today()
    obj, _ = LinkedInDailyUsage.objects.get_or_create(
        workspace_id=workspace_id,
        connection_id=connection_id,
        sequence_id=sequence_id,
        usage_date=today,
        action_type=action_type,
        defaults={'send_count': 0},
    )
    LinkedInDailyUsage.objects.filter(pk=obj.pk).update(send_count=F('send_count') + 1)


def get_usage_summary(
    *,
    workspace_id,
    usage_date: 'date | None' = None,
    sequence_id=None,
    connection_id=None,
) -> list:
    """Return aggregated usage rows for the given filters on the given date."""
    from django.db.models import Sum
    today = usage_date or date.today()
    qs = LinkedInDailyUsage.objects.filter(workspace_id=workspace_id, usage_date=today)
    if sequence_id:
        qs = qs.filter(sequence_id=sequence_id)
    if connection_id:
        qs = qs.filter(connection_id=connection_id)
    return list(
        qs.values('action_type', 'connection_id').annotate(total=Sum('send_count')).order_by('action_type')
    )
