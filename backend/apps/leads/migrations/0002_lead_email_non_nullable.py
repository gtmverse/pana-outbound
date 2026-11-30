# One-off: backfill NULL emails, then make email non-nullable.

from django.db import migrations, models


def backfill_null_emails(apps, schema_editor):
    """Set empty string for any existing NULL emails before making column non-nullable."""
    Lead = apps.get_model('leads', 'Lead')
    Lead.objects.filter(email__isnull=True).update(email='')


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ('leads', '0001_initial'),
    ]

    operations = [
        migrations.RunPython(backfill_null_emails, noop_reverse),
        migrations.AlterField(
            model_name='lead',
            name='email',
            field=models.EmailField(max_length=254),
        ),
    ]
