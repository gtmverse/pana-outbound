import uuid

from django.db import models


class SignalAccuracyReport(models.Model):
    event = models.OneToOneField(
        "events.Event",
        on_delete=models.CASCADE,
        related_name="signal_accuracy_report",
    )
    workspace = models.ForeignKey(
        "workspaces.Workspace",
        on_delete=models.CASCADE,
        related_name="signal_accuracy_reports",
    )

    generated_at = models.DateTimeField(auto_now_add=True)
    total_approved = models.IntegerField(default=0)
    total_matched_attendees = models.IntegerField(default=0)
    overall_accuracy_pct = models.FloatField(null=True)

    accuracy_by_type = models.JSONField(default=dict, blank=True)
    accuracy_by_platform = models.JSONField(default=dict, blank=True)
    accuracy_by_score_band = models.JSONField(default=dict, blank=True)

    matched_lead_ids = models.JSONField(default=list, blank=True)
    unmatched_signal_ids = models.JSONField(default=list, blank=True)

    class Meta:
        db_table = "signal_accuracy_reports"
        indexes = [
            models.Index(fields=["workspace", "generated_at"]),
        ]

    def __str__(self):
        return f"Accuracy report for {self.event_id}"
