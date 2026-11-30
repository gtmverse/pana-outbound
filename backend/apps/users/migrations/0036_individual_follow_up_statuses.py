from django.db import migrations, models


REMAP = {
    "not_started": "todo",
    "follow_up": "in_progress",
    "meeting": "in_progress",
    "not_interested": "cancelled",
}


def remap_statuses(apps, schema_editor):
    IndividualFollowUp = apps.get_model("users", "IndividualFollowUp")
    for old, new in REMAP.items():
        IndividualFollowUp.objects.filter(status=old).update(status=new)


class Migration(migrations.Migration):
    dependencies = [
        ("users", "0035_individual_follow_up"),
    ]

    operations = [
        migrations.RunPython(remap_statuses, migrations.RunPython.noop),
        migrations.AlterField(
            model_name="individualfollowup",
            name="status",
            field=models.CharField(
                choices=[
                    ("todo", "To-do"),
                    ("in_progress", "In-progress"),
                    ("completed", "Completed"),
                    ("blocked", "Blocked"),
                    ("cancelled", "Cancelled"),
                ],
                default="todo",
                max_length=20,
            ),
        ),
    ]
