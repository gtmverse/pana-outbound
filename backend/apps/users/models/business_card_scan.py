from django.db import models
import uuid

class BusinessCardScan(models.Model):
    """Tracks unique scans of business cards."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    business_card = models.ForeignKey(
        'users.BusinessCard',
        on_delete=models.CASCADE,
        related_name='scans'
    )
    visitor_id = models.CharField(max_length=255)  # Provided by frontend
    ip_address = models.GenericIPAddressField(null=True, blank=True)
    user_agent = models.TextField(null=True, blank=True)
    scanned_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'business_card_scans'
        # Ensure we can optionally enforce uniqueness per visitor/card if needed, 
        # but usually we want to see all scan attempts while filtering in analytics.
        ordering = ['-scanned_at']

    def __str__(self):
        return f"Scan for {self.business_card.full_name} by {self.visitor_id}"
