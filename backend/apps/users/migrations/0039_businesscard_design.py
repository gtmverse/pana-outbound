from django.db import migrations, models


def set_db_default(apps, schema_editor):
    # Lets servers still running the previous code insert cards while this rolls out.
    if schema_editor.connection.vendor == "postgresql":
        schema_editor.execute("ALTER TABLE business_cards ALTER COLUMN design SET DEFAULT '{}'::jsonb")


class Migration(migrations.Migration):

    dependencies = [
        ('users', '0038_account_closure_feedback'),
    ]

    operations = [
        migrations.AddField(
            model_name='businesscard',
            name='design',
            field=models.JSONField(blank=True, default=dict),
        ),
        migrations.RunPython(set_db_default, migrations.RunPython.noop),
    ]
