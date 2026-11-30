from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("leads", "0034_lead_scoring_fields"),
    ]

    operations = [
        migrations.AddField(
            model_name="lead",
            name="profile_image_url",
            field=models.URLField(blank=True, default="", max_length=1000),
        ),
    ]
