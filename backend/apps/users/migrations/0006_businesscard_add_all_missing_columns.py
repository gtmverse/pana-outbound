# Add all possibly missing business_cards columns in one go (production fix).

from django.db import migrations, connection


def add_all_missing_columns(apps, schema_editor):
    """Add every business_cards column that might be missing (idempotent)."""
    with connection.cursor() as cursor:
        if connection.vendor == 'postgresql':
            # Order doesn't matter; IF NOT EXISTS skips existing columns
            cursor.execute("ALTER TABLE business_cards ADD COLUMN IF NOT EXISTS website VARCHAR(500) NULL;")
            cursor.execute("ALTER TABLE business_cards ADD COLUMN IF NOT EXISTS address TEXT NULL;")
            cursor.execute("ALTER TABLE business_cards ADD COLUMN IF NOT EXISTS social_links JSONB NOT NULL DEFAULT '[]';")
            cursor.execute("ALTER TABLE business_cards ADD COLUMN IF NOT EXISTS layout_id VARCHAR(50) NOT NULL DEFAULT 'template-6';")
            cursor.execute("ALTER TABLE business_cards ADD COLUMN IF NOT EXISTS colors JSONB NOT NULL DEFAULT '{}';")
            cursor.execute("ALTER TABLE business_cards ADD COLUMN IF NOT EXISTS image_url VARCHAR(500) NULL;")
            cursor.execute("ALTER TABLE business_cards ADD COLUMN IF NOT EXISTS company_logo VARCHAR(500) NULL;")
            cursor.execute("ALTER TABLE business_cards ADD COLUMN IF NOT EXISTS designation VARCHAR(255) NULL;")
            cursor.execute("ALTER TABLE business_cards ADD COLUMN IF NOT EXISTS company_name VARCHAR(255) NULL;")
            cursor.execute("ALTER TABLE business_cards ADD COLUMN IF NOT EXISTS phone_country_code VARCHAR(10) NULL DEFAULT '+1';")
            cursor.execute("ALTER TABLE business_cards ADD COLUMN IF NOT EXISTS phone_number VARCHAR(20) NULL;")
            cursor.execute("ALTER TABLE business_cards ADD COLUMN IF NOT EXISTS full_name VARCHAR(255) NULL;")
            cursor.execute("ALTER TABLE business_cards ADD COLUMN IF NOT EXISTS work_email VARCHAR(254) NULL;")
            cursor.execute("ALTER TABLE business_cards ADD COLUMN IF NOT EXISTS invited_email VARCHAR(254) NULL;")
            cursor.execute("ALTER TABLE business_cards ADD COLUMN IF NOT EXISTS created_at TIMESTAMP WITH TIME ZONE NULL DEFAULT NOW();")
            cursor.execute("ALTER TABLE business_cards ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITH TIME ZONE NULL DEFAULT NOW();")
        else:
            cols = [
                ("website", "VARCHAR(500) NULL"),
                ("address", "TEXT NULL"),
                ("social_links", "TEXT NULL DEFAULT '[]'"),
                ("layout_id", "VARCHAR(50) NULL DEFAULT 'template-6'"),
                ("colors", "TEXT NULL DEFAULT '{}'"),
                ("image_url", "VARCHAR(500) NULL"),
                ("company_logo", "VARCHAR(500) NULL"),
                ("designation", "VARCHAR(255) NULL"),
                ("company_name", "VARCHAR(255) NULL"),
                ("phone_country_code", "VARCHAR(10) NULL DEFAULT '+1'"),
                ("phone_number", "VARCHAR(20) NULL"),
                ("full_name", "VARCHAR(255) NULL"),
                ("work_email", "VARCHAR(254) NULL"),
                ("invited_email", "VARCHAR(254) NULL"),
                ("created_at", "TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP"),
                ("updated_at", "TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP"),
            ]
            for col_name, col_def in cols:
                try:
                    cursor.execute(f"ALTER TABLE business_cards ADD COLUMN {col_name} {col_def};")
                except Exception as e:
                    if "duplicate column" not in str(e).lower():
                        raise


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ('users', '0005_businesscard_address_if_missing'),
    ]

    operations = [
        migrations.RunPython(add_all_missing_columns, noop_reverse),
    ]
