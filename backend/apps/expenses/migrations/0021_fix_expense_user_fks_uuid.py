# Fix expenses/budgets user FK columns: bigint -> uuid (User uses UUID)

from django.db import migrations


def fix_user_fk_columns(apps, schema_editor):
    """Alter user FK columns from bigint to uuid (PostgreSQL only)."""
    from django.db import connection

    if connection.vendor != "postgresql":
        return

    with connection.cursor() as cursor:
        # expenses: created_by_id, approved_by_id
        for col in ("created_by_id", "approved_by_id"):
            cursor.execute(
                f"ALTER TABLE expenses DROP COLUMN IF EXISTS {col} CASCADE"
            )
            cursor.execute(
                f"""
                ALTER TABLE expenses
                ADD COLUMN {col} uuid NULL
                REFERENCES users(id) ON DELETE SET NULL
                """
            )
        # budgets: created_by_id
        cursor.execute(
            "ALTER TABLE budgets DROP COLUMN IF EXISTS created_by_id CASCADE"
        )
        cursor.execute(
            """
            ALTER TABLE budgets
            ADD COLUMN created_by_id uuid NULL
            REFERENCES users(id) ON DELETE SET NULL
            """
        )


def reverse_fix(apps, schema_editor):
    """Reverse: restore bigint columns (for rollback only)."""
    from django.db import connection

    if connection.vendor != "postgresql":
        return

    with connection.cursor() as cursor:
        for col in ("created_by_id", "approved_by_id"):
            cursor.execute(
                f"ALTER TABLE expenses DROP COLUMN IF EXISTS {col} CASCADE"
            )
            cursor.execute(
                f"ALTER TABLE expenses ADD COLUMN {col} bigint NULL"
            )
        cursor.execute(
            "ALTER TABLE budgets DROP COLUMN IF EXISTS created_by_id CASCADE"
        )
        cursor.execute(
            "ALTER TABLE budgets ADD COLUMN created_by_id bigint NULL"
        )


class Migration(migrations.Migration):

    dependencies = [
        ("expenses", "0020_fix_invoice_uploaded_by_uuid"),
    ]

    operations = [
        migrations.RunPython(fix_user_fk_columns, reverse_fix),
    ]
