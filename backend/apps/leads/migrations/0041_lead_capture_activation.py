# Denormalized capture_activation on leads

import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("events", "0028_event_activations_touchpoint_types"),
        ("leads", "0040_alter_demobooking_mode_hubspot"),
    ]

    operations = [
        migrations.AddField(
            model_name="lead",
            name="capture_activation",
            field=models.ForeignKey(
                blank=True,
                help_text="Activation attributed at capture (QR / staff), if known",
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="captured_leads",
                to="events.eventactivation",
            ),
        ),
    ]
