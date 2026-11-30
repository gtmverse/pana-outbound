# Generated manually — awaiting_upload status for presigned bulk card scans

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("leads", "0045_lead_card_scan_batch"),
    ]

    operations = [
        migrations.AlterField(
            model_name="leadcardscanitem",
            name="status",
            field=models.CharField(
                choices=[
                    ("awaiting_upload", "Awaiting Upload"),
                    ("pending", "Pending"),
                    ("processing", "Processing"),
                    ("completed", "Completed"),
                    ("failed", "Failed"),
                    ("skipped", "Skipped"),
                ],
                db_index=True,
                default="pending",
                max_length=20,
            ),
        ),
    ]
