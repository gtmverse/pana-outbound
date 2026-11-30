from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("platform", "0003_event_directory_sheet_integration"),
    ]

    operations = [
        migrations.AddField(
            model_name="eventdirectorysheetintegration",
            name="webflow_site_token",
            field=models.TextField(blank=True, default=""),
        ),
        migrations.AddField(
            model_name="eventdirectorysheetintegration",
            name="webflow_collection_id",
            field=models.CharField(blank=True, default="", max_length=64),
        ),
        migrations.AddField(
            model_name="eventdirectorysheetintegration",
            name="webflow_locale_id",
            field=models.CharField(blank=True, default="", max_length=64),
        ),
        migrations.AddField(
            model_name="eventdirectorysheetintegration",
            name="last_webflow_sync_stats",
            field=models.JSONField(blank=True, default=dict),
        ),
    ]
