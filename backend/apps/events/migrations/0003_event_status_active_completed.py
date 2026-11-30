# Generated manually — lifecycle: Active | Completed only.

from django.db import migrations, models


def forwards_migrate_status(apps, schema_editor):
    Event = apps.get_model("events", "Event")
    Event.objects.filter(status="draft").update(status="active")
    Event.objects.filter(status="archived").update(status="completed")


def backwards_migrate_status(apps, schema_editor):
    Event = apps.get_model("events", "Event")
    Event.objects.filter(status="completed").update(status="archived")


class Migration(migrations.Migration):

    dependencies = [
        ("events", "0002_make_dates_nullable"),
    ]

    operations = [
        migrations.RunPython(forwards_migrate_status, backwards_migrate_status),
        migrations.AlterField(
            model_name="event",
            name="status",
            field=models.CharField(
                choices=[("active", "Active"), ("completed", "Completed")],
                default="active",
                max_length=50,
            ),
        ),
    ]
