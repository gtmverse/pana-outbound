from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("forms", "0001_initial"),
    ]

    operations = [
        migrations.AddField(
            model_name="formsubmission",
            name="is_spam",
            field=models.BooleanField(default=False, db_index=True),
        ),
    ]
