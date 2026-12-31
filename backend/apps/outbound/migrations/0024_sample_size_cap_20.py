from django.db import migrations, models
from django.db.models import Q


def cap_existing(apps, schema_editor):
    # "Everyone" (0) and anything above 20 become the new cap of 20.
    for name in ("AutopilotCampaign", "AutostartJob"):
        apps.get_model("outbound", name).objects.filter(Q(sample_size=0) | Q(sample_size__gt=20)).update(sample_size=20)


class Migration(migrations.Migration):

    dependencies = [
        ("outbound", "0023_audience_rules_prospect_lists"),
    ]

    operations = [
        migrations.AlterField(
            model_name="autopilotcampaign",
            name="sample_size",
            field=models.PositiveIntegerField(default=20),
        ),
        migrations.AlterField(
            model_name="autostartjob",
            name="sample_size",
            field=models.PositiveIntegerField(default=20),
        ),
        migrations.RunPython(cap_existing, migrations.RunPython.noop),
    ]
