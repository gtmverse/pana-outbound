from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("outbound", "0005_campaign_lead_locked_stage"),
    ]

    operations = [
        migrations.AddField(
            model_name="companyprofile",
            name="team_paused",
            field=models.BooleanField(default=False),
        ),
        migrations.AlterField(
            model_name="autostartjob",
            name="blocker",
            field=models.CharField(
                blank=True,
                choices=[("", "None"), ("mailbox", "Connect a mailbox"), ("credits", "Add credits"), ("paused", "Paused by you")],
                default="",
                max_length=16,
            ),
        ),
    ]
