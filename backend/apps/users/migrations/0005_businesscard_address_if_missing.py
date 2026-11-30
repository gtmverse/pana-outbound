# Migration to add business_cards.address if missing (production fix).

from django.db import migrations, connection


def add_address_column_if_missing(apps, schema_editor):
    """Add address column to business_cards if it does not exist (idempotent)."""
    with connection.cursor() as cursor:
        if connection.vendor == 'postgresql':
            cursor.execute("""
                ALTER TABLE business_cards
                ADD COLUMN IF NOT EXISTS address TEXT NULL;
            """)
        else:
            try:
                cursor.execute("ALTER TABLE business_cards ADD COLUMN address TEXT NULL;")
            except Exception as e:
                if "duplicate column" not in str(e).lower():
                    raise


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ('users', '0004_businesscard_website_if_missing'),
    ]

    operations = [
        migrations.RunPython(add_address_column_if_missing, noop_reverse),
    ]
