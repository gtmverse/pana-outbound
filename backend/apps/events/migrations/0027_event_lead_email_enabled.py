from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("events", "0026_event_public_listing"),
    ]

    operations = [
        migrations.AddField(
            model_name="event",
            name="external_lead_email_enabled",
            field=models.BooleanField(
                default=True,
                help_text="When false, skip external lead_created emails for leads captured at this event.",
            ),
        ),
        migrations.AddField(
            model_name="event",
            name="internal_lead_email_enabled",
            field=models.BooleanField(
                default=True,
                help_text="When false, skip internal lead_created_internal emails for leads captured at this event.",
            ),
        ),
    ]
