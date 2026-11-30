from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ("leads", "0007_lead_qualification_saas_interest"),
    ]

    operations = [
        migrations.RemoveField(
            model_name="lead",
            name="event_date_preference",
        ),
    ]

