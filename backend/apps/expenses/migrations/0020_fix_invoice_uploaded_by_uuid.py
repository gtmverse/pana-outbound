# Fix uploaded_by_id: production has bigint from repair_missing_tables, User uses UUID

from django.db import migrations


def fix_uploaded_by_column(apps, schema_editor):
    """Alter invoices.uploaded_by_id from bigint to uuid (PostgreSQL only)."""
    from django.db import connection

    if connection.vendor != "postgresql":
        return

    with connection.cursor() as cursor:
        # Drop and recreate column with correct type (bigint cannot cast to uuid)
        cursor.execute(
            "ALTER TABLE invoices DROP COLUMN IF EXISTS uploaded_by_id CASCADE"
        )
        cursor.execute(
            """
            ALTER TABLE invoices
            ADD COLUMN uploaded_by_id uuid NULL
            REFERENCES users(id) ON DELETE SET NULL
            """
        )


def reverse_fix(apps, schema_editor):
    """Reverse: drop uuid column and add bigint (for rollback only)."""
    from django.db import connection

    if connection.vendor != "postgresql":
        return

    with connection.cursor() as cursor:
        cursor.execute(
            "ALTER TABLE invoices DROP COLUMN IF EXISTS uploaded_by_id CASCADE"
        )
        cursor.execute(
            "ALTER TABLE invoices ADD COLUMN uploaded_by_id bigint NULL"
        )


class Migration(migrations.Migration):

    dependencies = [
        ("expenses", "0019_merge_20260304_1323"),
    ]

    operations = [
        migrations.RunPython(fix_uploaded_by_column, reverse_fix),
    ]
