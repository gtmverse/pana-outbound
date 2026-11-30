from django.db import migrations, models

from apps.platform.fields import DirectoryEmbeddingField


def _pgvector_available(cursor) -> bool:
    cursor.execute("SELECT 1 FROM pg_available_extensions WHERE name = 'vector'")
    return cursor.fetchone() is not None


def _add_embedding_columns(apps, schema_editor):
    table = "event_directory_entries"
    vendor = schema_editor.connection.vendor
    with schema_editor.connection.cursor() as cursor:
        if vendor == "postgresql" and not _pgvector_available(cursor):
            # Vanilla Postgres (e.g. local Windows install) — store embeddings as
            # text so the app runs; vector search stays disabled (see apps.py).
            cursor.execute(
                f"""
                ALTER TABLE {table}
                  ADD COLUMN IF NOT EXISTS embedding text NULL,
                  ADD COLUMN IF NOT EXISTS embedding_model varchar(64) NOT NULL DEFAULT '',
                  ADD COLUMN IF NOT EXISTS embedding_hash varchar(64) NOT NULL DEFAULT '',
                  ADD COLUMN IF NOT EXISTS embedding_updated_at timestamptz NULL
                """
            )
            return
        if vendor == "postgresql":
            cursor.execute("SELECT 1 FROM pg_available_extensions WHERE name = 'vector'")
            has_vector = bool(cursor.fetchone())
            if has_vector:
                cursor.execute("CREATE EXTENSION IF NOT EXISTS vector")
                cursor.execute(
                    f"""
                    ALTER TABLE {table}
                      ADD COLUMN IF NOT EXISTS embedding vector(1536),
                      ADD COLUMN IF NOT EXISTS embedding_model varchar(64) NOT NULL DEFAULT '',
                      ADD COLUMN IF NOT EXISTS embedding_hash varchar(64) NOT NULL DEFAULT '',
                      ADD COLUMN IF NOT EXISTS embedding_updated_at timestamptz NULL
                    """
                )
                cursor.execute(
                    f"""
                    CREATE INDEX IF NOT EXISTS event_directory_embedding_hnsw_idx
                      ON {table}
                      USING hnsw (embedding vector_cosine_ops)
                    """
                )
                return
        ts_type = "timestamptz" if vendor == "postgresql" else "datetime"
        cursor.execute(f"ALTER TABLE {table} ADD COLUMN embedding TEXT NULL")
        cursor.execute(
            f"ALTER TABLE {table} ADD COLUMN embedding_model varchar(64) NOT NULL DEFAULT ''"
        )
        cursor.execute(
            f"ALTER TABLE {table} ADD COLUMN embedding_hash varchar(64) NOT NULL DEFAULT ''"
        )
        cursor.execute(
            f"ALTER TABLE {table} ADD COLUMN embedding_updated_at {ts_type} NULL"
        )


def _drop_embedding_columns(apps, schema_editor):
    table = "event_directory_entries"
    vendor = schema_editor.connection.vendor
    with schema_editor.connection.cursor() as cursor:
        if vendor == "postgresql":
            cursor.execute(
                "DROP INDEX IF EXISTS event_directory_embedding_hnsw_idx"
            )
        for column in (
            "embedding",
            "embedding_model",
            "embedding_hash",
            "embedding_updated_at",
        ):
            cursor.execute(f"ALTER TABLE {table} DROP COLUMN IF EXISTS {column}")


class Migration(migrations.Migration):
    dependencies = [
        ("platform", "0010_repair_sitescrapejob_publish_columns"),
    ]

    operations = [
        migrations.SeparateDatabaseAndState(
            state_operations=[
                migrations.AddField(
                    model_name="eventdirectoryentry",
                    name="embedding",
                    field=DirectoryEmbeddingField(blank=True, dimensions=1536, null=True),
                ),
                migrations.AddField(
                    model_name="eventdirectoryentry",
                    name="embedding_model",
                    field=models.CharField(blank=True, default="", max_length=64),
                ),
                migrations.AddField(
                    model_name="eventdirectoryentry",
                    name="embedding_hash",
                    field=models.CharField(blank=True, default="", max_length=64),
                ),
                migrations.AddField(
                    model_name="eventdirectoryentry",
                    name="embedding_updated_at",
                    field=models.DateTimeField(blank=True, null=True),
                ),
            ],
            database_operations=[
                migrations.RunPython(_add_embedding_columns, _drop_embedding_columns),
            ],
        ),
    ]
