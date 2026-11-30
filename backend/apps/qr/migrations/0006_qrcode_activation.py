# Link QR codes to event activations

import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("events", "0028_event_activations_touchpoint_types"),
        ("qr", "0005_rename_qr_code_act_qr_code_created_idx_qr_code_act_qr_code_0a429a_idx"),
    ]

    operations = [
        migrations.AddField(
            model_name="qrcode",
            name="activation",
            field=models.ForeignKey(
                blank=True,
                help_text="Optional event activation this QR belongs to",
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="qr_codes",
                to="events.eventactivation",
            ),
        ),
    ]
