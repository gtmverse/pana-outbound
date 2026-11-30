import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("events", "0001_initial"),
        ("leads", "0005_leadactivity"),
    ]

    operations = [
        migrations.AddField(
            model_name="demobooking",
            name="workspace_event",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="demo_bookings",
                to="events.event",
            ),
        ),
    ]
