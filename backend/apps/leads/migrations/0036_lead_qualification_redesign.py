from django.db import migrations, models


def migrate_decision_maker_to_role(apps, schema_editor):
    Lead = apps.get_model("leads", "Lead")
    Lead.objects.filter(decision_maker=True).update(decision_role="decision_maker")


def migrate_interested_in_to_list(apps, schema_editor):
    Lead = apps.get_model("leads", "Lead")
    for lead in Lead.objects.exclude(interested_in="").exclude(interested_in__isnull=True):
        slug = (lead.interested_in or "").strip()
        if slug:
            lead.interested_in_list = [slug]
            lead.save(update_fields=["interested_in_list"])


def migrate_timeline_future(apps, schema_editor):
    Lead = apps.get_model("leads", "Lead")
    Lead.objects.filter(purchase_timeline="6_plus_months").update(
        purchase_timeline="future"
    )


class Migration(migrations.Migration):

    dependencies = [
        ("leads", "0035_lead_profile_image_url"),
    ]

    operations = [
        migrations.AddField(
            model_name="lead",
            name="decision_role",
            field=models.CharField(
                blank=True,
                choices=[
                    ("decision_maker", "Decision Maker"),
                    ("influencer", "Influencer"),
                    ("evaluator", "Evaluator"),
                    ("end_user", "End User"),
                ],
                default="",
                max_length=32,
            ),
        ),
        migrations.RunPython(migrate_decision_maker_to_role, migrations.RunPython.noop),
        migrations.AddField(
            model_name="lead",
            name="interested_in_list",
            field=models.JSONField(blank=True, default=list),
        ),
        migrations.RunPython(migrate_interested_in_to_list, migrations.RunPython.noop),
        migrations.RemoveField(
            model_name="lead",
            name="interested_in",
        ),
        migrations.RenameField(
            model_name="lead",
            old_name="interested_in_list",
            new_name="interested_in",
        ),
        migrations.RunPython(migrate_timeline_future, migrations.RunPython.noop),
        migrations.AlterField(
            model_name="lead",
            name="purchase_timeline",
            field=models.CharField(
                blank=True,
                choices=[
                    ("immediate", "Immediately"),
                    ("0_30_days", "30 Days"),
                    ("1_3_months", "3 Months"),
                    ("3_6_months", "6 Months"),
                    ("future", "Future"),
                    ("unknown", "Unknown"),
                ],
                max_length=32,
                null=True,
            ),
        ),
        migrations.AlterField(
            model_name="lead",
            name="deal_budget_range",
            field=models.CharField(
                blank=True,
                choices=[
                    ("under_5k", "<$5k"),
                    ("5k_20k", "5–20k"),
                    ("20k_50k", "20–50k"),
                    ("50k_100k", "50–100k"),
                    ("100k_plus", "100k+"),
                    ("unknown", "Unknown"),
                ],
                max_length=32,
                null=True,
            ),
        ),
    ]
