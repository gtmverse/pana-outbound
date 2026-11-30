from django.db import migrations, models

import apps.platform.fields


def _add_search_index(apps, schema_editor):
    if schema_editor.connection.vendor != "postgresql":
        return
    schema_editor.execute(
        """
        CREATE INDEX IF NOT EXISTS evdir_search_vector_gin
        ON event_directory_entries
        USING gin (search_vector)
        """
    )


def _drop_search_index(apps, schema_editor):
    if schema_editor.connection.vendor != "postgresql":
        return
    schema_editor.execute("DROP INDEX IF EXISTS evdir_search_vector_gin")


class Migration(migrations.Migration):
    dependencies = [
        ("platform", "0011_directory_entry_embeddings"),
    ]

    operations = [
        migrations.AddField(
            model_name="eventdirectoryentry",
            name="normalized_country",
            field=models.CharField(blank=True, default="", max_length=2),
        ),
        migrations.AddField(
            model_name="eventdirectoryentry",
            name="normalized_region",
            field=models.CharField(blank=True, default="", max_length=32),
        ),
        migrations.AddField(
            model_name="eventdirectoryentry",
            name="normalized_city",
            field=models.CharField(blank=True, default="", max_length=128),
        ),
        migrations.AddField(
            model_name="eventdirectoryentry",
            name="schedule_flag",
            field=models.CharField(
                blank=True,
                default="",
                help_text="Set to past when the event end date has passed. Does not unpublish the row.",
                max_length=16,
            ),
        ),
        migrations.AddField(
            model_name="eventdirectoryentry",
            name="search_vector",
            field=apps.platform.fields.DirectorySearchVectorField(
                blank=True, editable=False, null=True
            ),
        ),
        migrations.AddIndex(
            model_name="eventdirectoryentry",
            index=models.Index(fields=["normalized_country"], name="evdir_country_idx"),
        ),
        migrations.AddIndex(
            model_name="eventdirectoryentry",
            index=models.Index(fields=["normalized_region"], name="evdir_region_idx"),
        ),
        migrations.AddIndex(
            model_name="eventdirectoryentry",
            index=models.Index(fields=["schedule_flag"], name="evdir_sched_flag_idx"),
        ),
        migrations.RunPython(_add_search_index, _drop_search_index),
    ]
