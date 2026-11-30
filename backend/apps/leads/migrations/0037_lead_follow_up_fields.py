from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("leads", "0036_lead_qualification_redesign"),
    ]

    operations = [
        migrations.AddField(
            model_name="lead",
            name="next_action",
            field=models.CharField(
                blank=True,
                choices=[
                    ("email", "Email"),
                    ("call", "Call"),
                    ("whatsapp", "WhatsApp"),
                    ("schedule_demo", "Schedule Demo"),
                    ("meeting", "Meeting"),
                    ("proposal", "Proposal"),
                    ("no_action", "No Action"),
                ],
                default="",
                max_length=32,
            ),
        ),
        migrations.AddField(
            model_name="lead",
            name="detailed_next_action",
            field=models.CharField(blank=True, default="", max_length=300),
        ),
        migrations.AddField(
            model_name="lead",
            name="follow_up_reminder",
            field=models.CharField(
                blank=True,
                choices=[
                    ("1_day_before", "1 day before"),
                    ("1_hour_before", "1 hour before"),
                    ("3_days_before", "3 days before"),
                    ("none", "None"),
                ],
                default="",
                max_length=32,
            ),
        ),
    ]
