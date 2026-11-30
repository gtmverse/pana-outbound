# Migration to add missing business_cards columns (fixes production where table was created without them).

from django.db import migrations, connection


def add_missing_business_cards_columns(apps, schema_editor):
    """Add website, address (and other possibly missing columns) to business_cards if they do not exist (idempotent)."""
    with connection.cursor() as cursor:
        if connection.vendor == 'postgresql':
            cursor.execute("ALTER TABLE business_cards ADD COLUMN IF NOT EXISTS website VARCHAR(500) NULL;")
            cursor.execute("ALTER TABLE business_cards ADD COLUMN IF NOT EXISTS address TEXT NULL;")
        else:
            for col_sql in [
                "ALTER TABLE business_cards ADD COLUMN website VARCHAR(500) NULL",
                "ALTER TABLE business_cards ADD COLUMN address TEXT NULL",
            ]:
                try:
                    cursor.execute(col_sql + ";")
                except Exception as e:
                    if "duplicate column" not in str(e).lower():
                        raise


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ('users', '0003_merge_20260220_1145'),
    ]

    operations = [
        migrations.RunPython(add_missing_business_cards_columns, noop_reverse),
    ]
