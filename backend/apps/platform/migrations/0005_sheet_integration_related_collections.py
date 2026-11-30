from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("platform", "0004_sheet_integration_webflow"),
    ]

    operations = [
        migrations.AddField(
            model_name="eventdirectorysheetintegration",
            name="webflow_related_collections",
            field=models.JSONField(
                blank=True,
                default=dict,
                help_text=(
                    "Map of related CMS collections: locations, industries, "
                    "formats, audiences, prices → collection IDs"
                ),
            ),
        ),
    ]
