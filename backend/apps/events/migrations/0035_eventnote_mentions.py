from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("events", "0034_eventnote"),
    ]

    operations = [
        migrations.AlterField(
            model_name="eventnote",
            name="body",
            field=models.TextField(blank=True, default=""),
        ),
        migrations.AddField(
            model_name="eventnote",
            name="mentioned_user_ids",
            field=models.JSONField(
                blank=True,
                default=list,
                help_text="Workspace member user UUIDs mentioned in this note.",
            ),
        ),
    ]
