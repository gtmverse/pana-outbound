from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("leads", "0030_merge_0028_mode_and_0029_lead_source"),
    ]

    operations = [
        migrations.AddField(
            model_name="lead",
            name="state",
            field=models.CharField(blank=True, max_length=100),
        ),
    ]
