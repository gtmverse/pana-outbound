from django.db import migrations, models


DEFAULT_PLATFORM_BY_NAME = {
    'New Lead Welcome': 'lead_created',
    'Lead Assignment Notification': 'lead_assigned',
    'New lead captured — Internal notification': 'lead_created_internal',
}


def backfill_platform_template_ids(apps, schema_editor):
    EmailTemplate = apps.get_model('emails', 'EmailTemplate')
    for name, platform_id in DEFAULT_PLATFORM_BY_NAME.items():
        EmailTemplate.objects.filter(
            name=name,
            is_default=True,
        ).exclude(
            platform_template_id=platform_id,
        ).update(platform_template_id=platform_id)


class Migration(migrations.Migration):

    dependencies = [
        ('emails', '0003_alter_emailtrigger_trigger_type'),
    ]

    operations = [
        migrations.AddField(
            model_name='emailtemplate',
            name='platform_template_id',
            field=models.CharField(
                blank=True,
                default='',
                help_text='When set, body is rendered from a React Email platform template (e.g. lead_created)',
                max_length=64,
            ),
        ),
        migrations.RunPython(backfill_platform_template_ids, migrations.RunPython.noop),
    ]
