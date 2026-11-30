# Rename pana lifecycle pipeline → opportunity + attend demo status label

from django.db import migrations, models


def forwards_rename_pipeline(apps, schema_editor):
    WorkspaceContact = apps.get_model("leads", "WorkspaceContact")
    WorkspaceContact.objects.filter(pana_lifecycle_stage="pipeline").update(
        pana_lifecycle_stage="opportunity"
    )


def backwards_rename_opportunity(apps, schema_editor):
    WorkspaceContact = apps.get_model("leads", "WorkspaceContact")
    WorkspaceContact.objects.filter(pana_lifecycle_stage="opportunity").update(
        pana_lifecycle_stage="pipeline"
    )


class Migration(migrations.Migration):

    dependencies = [
        ("leads", "0058_merge_20260901_1633"),
    ]

    operations = [
        migrations.RunPython(forwards_rename_pipeline, backwards_rename_opportunity),
        migrations.AlterField(
            model_name="workspacecontact",
            name="pana_lifecycle_stage",
            field=models.CharField(
                choices=[
                    ("contact", "Contact"),
                    ("lead", "Lead"),
                    ("demo_booked", "Demo Booked"),
                    ("opportunity", "Opportunity"),
                    ("customer", "Customer"),
                ],
                db_index=True,
                default="contact",
                max_length=32,
            ),
        ),
        migrations.AlterField(
            model_name="demobooking",
            name="status",
            field=models.CharField(
                choices=[
                    ("scheduled", "Scheduled"),
                    ("completed", "Attended"),
                    ("cancelled", "Cancelled"),
                    ("no-show", "No-Show"),
                    ("rescheduled", "Rescheduled"),
                    ("demo_booked", "Demo Booked"),
                ],
                default="scheduled",
                max_length=50,
            ),
        ),
    ]
