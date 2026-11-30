import uuid
from django.db import models
from django.conf import settings

class LeadActivity(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    lead = models.ForeignKey('leads.Lead', on_delete=models.CASCADE, related_name='activities')
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True)
    action = models.CharField(max_length=100) # 'lead_created', 'lead_updated', 'status_changed', etc.
    details = models.TextField(blank=True)
    changes = models.JSONField(default=dict, blank=True) # {'field': {'old': ..., 'new': ...}}
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'lead_activities'
        ordering = ['-created_at']
        indexes = [
            models.Index(
                fields=['lead', 'action', 'created_at'],
                name='lead_act_lead_act_created',
            ),
            models.Index(
                fields=['action', 'created_at'],
                name='lead_act_action_created',
            ),
        ]

    def __str__(self):
        return f"{self.action} on {self.lead.display_name} by {self.user}"
