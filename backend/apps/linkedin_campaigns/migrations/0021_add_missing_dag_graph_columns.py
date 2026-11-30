# Fields that were edited into 0001_initial after it had already been applied
# on some environments. Fresh DBs already have them via 0001; this migration
# is idempotent and only adds what is missing.

from django.db import migrations, connection


def add_missing_dag_columns(apps, schema_editor):
    with connection.cursor() as cursor:
        if connection.vendor == 'postgresql':
            cursor.execute(
                "ALTER TABLE linkedin_sequences "
                "ADD COLUMN IF NOT EXISTS dag_graph jsonb NOT NULL DEFAULT '{}'::jsonb;"
            )
            cursor.execute(
                "ALTER TABLE linkedin_sequence_steps "
                "ADD COLUMN IF NOT EXISTS node_id varchar(64) NOT NULL DEFAULT '';"
            )
            cursor.execute(
                "ALTER TABLE linkedin_sequence_steps "
                "ADD COLUMN IF NOT EXISTS step_type varchar(32) NOT NULL DEFAULT 'action';"
            )
            cursor.execute(
                "ALTER TABLE linkedin_sequence_steps "
                "ADD COLUMN IF NOT EXISTS condition_type varchar(64) NOT NULL DEFAULT '';"
            )
            cursor.execute(
                "ALTER TABLE linkedin_sequence_steps "
                "ADD COLUMN IF NOT EXISTS next_step_yes_id uuid NULL;"
            )
            cursor.execute(
                "ALTER TABLE linkedin_sequence_steps "
                "ADD COLUMN IF NOT EXISTS next_step_no_id uuid NULL;"
            )
            cursor.execute(
                "ALTER TABLE linkedin_sequence_enrollments "
                "ADD COLUMN IF NOT EXISTS wait_until timestamptz NULL;"
            )
            cursor.execute(
                "ALTER TABLE linkedin_sequence_enrollments "
                "ADD COLUMN IF NOT EXISTS current_step_id uuid NULL;"
            )
            cursor.execute(
                "CREATE INDEX IF NOT EXISTS linkedin_sequence_steps_node_id_idx "
                "ON linkedin_sequence_steps (node_id);"
            )
            return

        # SQLite / other: best-effort add; ignore duplicate-column errors.
        cols = [
            ("linkedin_sequences", "dag_graph", "TEXT NOT NULL DEFAULT '{}'"),
            ("linkedin_sequence_steps", "node_id", "varchar(64) NOT NULL DEFAULT ''"),
            ("linkedin_sequence_steps", "step_type", "varchar(32) NOT NULL DEFAULT 'action'"),
            ("linkedin_sequence_steps", "condition_type", "varchar(64) NOT NULL DEFAULT ''"),
            ("linkedin_sequence_steps", "next_step_yes_id", "char(32) NULL"),
            ("linkedin_sequence_steps", "next_step_no_id", "char(32) NULL"),
            ("linkedin_sequence_enrollments", "wait_until", "datetime NULL"),
            ("linkedin_sequence_enrollments", "current_step_id", "char(32) NULL"),
        ]
        for table, col_name, col_def in cols:
            try:
                cursor.execute(f"ALTER TABLE {table} ADD COLUMN {col_name} {col_def};")
            except Exception as exc:
                if "duplicate column" not in str(exc).lower():
                    raise


class Migration(migrations.Migration):

    dependencies = [
        ('linkedin_campaigns', '0020_remove_linkedincampaign_created_by_and_more'),
    ]

    operations = [
        migrations.RunPython(add_missing_dag_columns, migrations.RunPython.noop),
    ]
