from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("pre_event_signals", "0005_preeventsignalconfig_max_engager_scrapes"),
    ]

    operations = [
        migrations.AddField(
            model_name="socialsignal",
            name="enrichment_data",
            field=models.JSONField(blank=True, default=dict),
        ),
        migrations.AlterField(
            model_name="socialsignal",
            name="review_status",
            field=models.CharField(
                choices=[
                    ("pending", "Pending"),
                    ("enriched_pending_review", "Enriched — pending review"),
                    ("approved", "Approved"),
                    ("dismissed", "Dismissed"),
                ],
                default="pending",
                max_length=30,
            ),
        ),
    ]
