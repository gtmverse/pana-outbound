"""Drop the tables of the removed olai_lifecycle app (Pana Olai lifecycle emails)."""

from django.db import migrations

OLAI_TABLES = (
    'olai_lifecycle_email_sends',
    'olai_marketing_email_consents',
    'olai_product_signals',
)


def forget_olai_lifecycle_migrations(apps, schema_editor):
    schema_editor.execute(
        "DELETE FROM django_migrations WHERE app = 'olai_lifecycle'"
    )


class Migration(migrations.Migration):

    dependencies = [
        ('users', '0003_delete_account_closure_feedback'),
    ]

    operations = [
        *[
            migrations.RunSQL(
                sql=f'DROP TABLE IF EXISTS {table}',
                reverse_sql=migrations.RunSQL.noop,
            )
            for table in OLAI_TABLES
        ],
        migrations.RunPython(
            forget_olai_lifecycle_migrations,
            migrations.RunPython.noop,
        ),
    ]
