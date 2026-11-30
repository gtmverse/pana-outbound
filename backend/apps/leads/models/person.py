import uuid
from django.db import models

class Person(models.Model):
    """
    Unified Identity across all events.
    Created by merging Leads with matching email/phone.
    """
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    
    primary_email = models.EmailField(null=True, blank=True)    
    primary_phone = models.CharField(max_length=50, blank=True, null=True, db_index=True)
    
    full_name = models.CharField(max_length=255)
    current_company = models.CharField(max_length=255, blank=True)
    current_title = models.CharField(max_length=255, blank=True)
    linkedin_url = models.URLField(max_length=500, blank=True, default='', db_index=True)

    # Merge history and Engagement
    merged_lead_ids = models.JSONField(default=list, blank=True)
    first_seen_event = models.ForeignKey('events.Event', on_delete=models.SET_NULL, null=True, related_name='first_seen_persons')
    last_seen_event = models.ForeignKey('events.Event', on_delete=models.SET_NULL, null=True, related_name='last_seen_persons')
    total_events_attended = models.IntegerField(default=1)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'persons'
        constraints = [
            models.UniqueConstraint(
                fields=['primary_email'],
                condition=models.Q(primary_email__isnull=False) & ~models.Q(primary_email=''),
                name='unique_person_primary_email',
            ),
        ]
    
    def __str__(self):
        return f"{self.full_name} <{self.primary_email}>"
