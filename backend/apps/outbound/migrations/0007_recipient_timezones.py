"""Send autopilot email in each prospect's own time zone.

1. Fill Lead.local_timezone for Apollo prospects from the cached Apollo record.
2. Turn on use_recipient_timezone for every autopilot sequence.
3. Move each active enrollment's next send into the prospect's window on the
   same date (never into the past), so queued emails follow too.
"""

from datetime import timedelta

from django.db import migrations
from django.utils import timezone


def forwards(apps, schema_editor):
    from apps.email_campaigns.services.enrollment import (
        BEAT_PICKUP_BUFFER_SECONDS,
        _recipient_zone,
        _shift_to_recipient_window,
    )
    from apps.leads.services.local_timezone import resolve

    Lead = apps.get_model("leads", "Lead")
    ApolloPersonCache = apps.get_model("outbound", "ApolloPersonCache")
    AutopilotCampaign = apps.get_model("outbound", "AutopilotCampaign")
    EmailSequence = apps.get_model("email_campaigns", "EmailSequence")
    SequenceEnrollment = apps.get_model("email_campaigns", "SequenceEnrollment")

    leads = Lead.objects.exclude(apollo_person_id="").exclude(apollo_person_id__isnull=True).filter(local_timezone="")
    for lead in leads.iterator():
        row = ApolloPersonCache.objects.filter(apollo_id=lead.apollo_person_id).first()
        data = row.data if row and isinstance(row.data, dict) else {}
        zone = resolve(data.get("time_zone"), data.get("country") or lead.country)
        if zone:
            Lead.objects.filter(pk=lead.pk).update(local_timezone=zone)

    seq_ids = list(
        AutopilotCampaign.objects.exclude(email_sequence_id=None).values_list("email_sequence_id", flat=True)
    )
    EmailSequence.objects.filter(id__in=seq_ids).update(use_recipient_timezone=True)

    floor = timezone.now() + timedelta(seconds=BEAT_PICKUP_BUFFER_SECONDS)
    enrollments = SequenceEnrollment.objects.filter(
        sequence_id__in=seq_ids, status="active", next_send_at__isnull=False
    ).select_related("sequence", "lead")
    for enr in enrollments.iterator():
        zone = _recipient_zone(enr.sequence, enr.lead)
        if zone is None:
            continue
        moved = _shift_to_recipient_window(enr.sequence, enr.next_send_at, zone, floor=floor)
        if moved != enr.next_send_at:
            SequenceEnrollment.objects.filter(pk=enr.pk).update(next_send_at=moved)


class Migration(migrations.Migration):
    dependencies = [
        ("outbound", "0006_account_research"),
        ("leads", "0006_lead_local_timezone"),
        ("email_campaigns", "0006_emailsequence_use_recipient_timezone"),
    ]

    operations = [migrations.RunPython(forwards, migrations.RunPython.noop)]
