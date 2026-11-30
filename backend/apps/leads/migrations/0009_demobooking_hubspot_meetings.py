from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("leads", "0008_remove_lead_event_date_preference"),
    ]

    operations = [
        migrations.AddField(
            model_name="demobooking",
            name="hubspot_meeting_id",
            field=models.CharField(
                blank=True,
                db_index=True,
                max_length=64,
                null=True,
                unique=True,
            ),
        ),
        migrations.AddField(
            model_name="demobooking",
            name="raw_hubspot_meeting_data",
            field=models.JSONField(blank=True, default=dict),
        ),
        migrations.AddIndex(
            model_name="demobooking",
            index=models.Index(
                fields=["workspace", "source"],
                name="demo_bookings_ws_src_idx",
            ),
        ),
    ]
