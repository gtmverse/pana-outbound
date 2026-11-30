from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ("events", "0006_discovered_event_denorm_and_stale"),
        ("emails", "0002_seed_internal_lead_notification"),
    ]

    operations = [
        migrations.AddField(
            model_name="event",
            name="external_lead_template",
            field=models.ForeignKey(
                blank=True,
                help_text="Template sent to the lead when captured at this event (lead_created)",
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="events_as_external_lead",
                to="emails.emailtemplate",
            ),
        ),
        migrations.AddField(
            model_name="event",
            name="internal_lead_template",
            field=models.ForeignKey(
                blank=True,
                help_text="Template sent to the internal team when a lead is captured at this event (lead_created_internal)",
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="events_as_internal_lead",
                to="emails.emailtemplate",
            ),
        ),
    ]
