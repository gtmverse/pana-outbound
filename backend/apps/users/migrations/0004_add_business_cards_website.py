# Add business_cards.website if missing (production may have been created without it).

from django.db import migrations, connection


def add_website_column_if_not_exists(apps, schema_editor):
    with connection.cursor() as cursor:
        if connection.vendor == 'postgresql':
            cursor.execute(
                "ALTER TABLE business_cards ADD COLUMN IF NOT EXISTS website VARCHAR(500) NULL;"
            )
        else:
            from django.db.utils import OperationalError
            try:
                cursor.execute(
                    "ALTER TABLE business_cards ADD COLUMN website VARCHAR(500) NULL;"
                )
            except OperationalError as e:
                if "duplicate column" not in str(e).lower():
                    raise


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ('users', '0003_merge_20260220_1145'),
    ]

    operations = [
        migrations.RunPython(add_website_column_if_not_exists, noop_reverse),
    ]
