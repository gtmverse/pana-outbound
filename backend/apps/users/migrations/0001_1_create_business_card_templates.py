# Migration to ensure business_card_templates table exists before 0002_initial.
# Fixes production where users.0001_initial was applied without this table.

from django.db import migrations, connection


def create_table_if_not_exists(apps, schema_editor):
    with connection.cursor() as cursor:
        cursor.execute("""
            CREATE TABLE IF NOT EXISTS business_card_templates (
                id UUID NOT NULL PRIMARY KEY,
                name VARCHAR(255) NOT NULL DEFAULT 'Default Template',
                layout_id VARCHAR(50) NOT NULL DEFAULT 'template-6',
                colors JSONB NOT NULL DEFAULT '{}',
                enabled_fields JSONB NOT NULL DEFAULT '[]',
                required_fields JSONB NOT NULL DEFAULT '[]',
                field_labels JSONB NOT NULL DEFAULT '{}',
                is_active BOOLEAN NOT NULL DEFAULT false,
                created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
                updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
            );
        """)


def noop_reverse(apps, schema_editor):
    # Do not drop the table on reverse; 0002 may have added columns.
    pass


class Migration(migrations.Migration):

    dependencies = [
        ('users', '0001_initial'),
    ]

    operations = [
        migrations.RunPython(create_table_if_not_exists, noop_reverse),
    ]
