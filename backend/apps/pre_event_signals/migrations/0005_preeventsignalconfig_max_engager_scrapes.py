from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("pre_event_signals", "0004_icp_scoring_and_accuracy_report"),
    ]

    operations = [
        migrations.AddField(
            model_name="preeventsignalconfig",
            name="max_engager_scrapes_per_run",
            field=models.IntegerField(
                default=20,
                help_text="Cap linkedin-post-reactions Apify runs per scrape (cost control)",
            ),
        ),
    ]
