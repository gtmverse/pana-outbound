from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ("events", "0041_eventinvitation_unique_event_invitation_event_phone"),
        ("landing_pages", "0002_landingpage_ai_chat_history"),
    ]

    operations = [
        migrations.AddField(
            model_name="landingpage",
            name="event",
            field=models.OneToOneField(
                blank=True,
                help_text="When set, this row is that event's named landing page, not a reusable template.",
                null=True,
                on_delete=django.db.models.deletion.CASCADE,
                related_name="owned_landing_page",
                to="events.event",
            ),
        ),
    ]
