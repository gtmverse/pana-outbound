# Generated manually — track one-time connection follow-up email from business card capture.

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("leads", "0013_alter_lead_source"),
    ]

    operations = [
        migrations.AddField(
            model_name="lead",
            name="connection_follow_up_sent_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
    ]
