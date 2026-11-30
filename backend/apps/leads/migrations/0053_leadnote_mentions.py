from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("leads", "0052_leadnote"),
    ]

    operations = [
        migrations.AlterField(
            model_name="leadnote",
            name="body",
            field=models.TextField(blank=True, default=""),
        ),
        migrations.AddField(
            model_name="leadnote",
            name="mentioned_user_ids",
            field=models.JSONField(
                blank=True,
                default=list,
                help_text="Workspace member user UUIDs mentioned in this note.",
            ),
        ),
    ]
