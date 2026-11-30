from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("platform", "0001_initial"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.AddField(
            model_name="eventdirectoryimportbatch",
            name="status",
            field=models.CharField(
                choices=[
                    ("pending", "Pending"),
                    ("running", "Running"),
                    ("completed", "Completed"),
                    ("failed", "Failed"),
                ],
                db_index=True,
                default="completed",
                max_length=20,
            ),
        ),
        migrations.AddField(
            model_name="eventdirectoryimportbatch",
            name="source_file",
            field=models.FileField(
                blank=True,
                null=True,
                upload_to="platform/directory-imports/%Y/%m/",
            ),
        ),
    ]
