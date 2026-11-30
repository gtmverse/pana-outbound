from django.db import migrations, models


def fill_search_vectors(apps, schema_editor):
    if schema_editor.connection.vendor != "postgresql":
        return
    from apps.platform.services.directory_search import refresh_search_vectors

    refresh_search_vectors()


class Migration(migrations.Migration):
    dependencies = [
        ("platform", "0015_agent_review_fixes"),
    ]

    operations = [
        migrations.AddField(
            model_name="eventdirectoryentry",
            name="next_edition_checked_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.RunPython(fill_search_vectors, migrations.RunPython.noop),
    ]
