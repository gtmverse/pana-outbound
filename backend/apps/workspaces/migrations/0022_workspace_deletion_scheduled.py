from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('workspaces', '0021_workspaceicpconfig_signal_weight_overrides'),
    ]

    operations = [
        migrations.AddField(
            model_name='workspace',
            name='deletion_cancel_token',
            field=models.CharField(blank=True, max_length=64, null=True),
        ),
        migrations.AddField(
            model_name='workspace',
            name='deletion_scheduled_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
    ]
