from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('workspaces', '0025_workspace_stripe_billing'),
    ]

    operations = [
        migrations.AddField(
            model_name='workspace',
            name='plan_tier',
            field=models.CharField(blank=True, default='free', max_length=64),
        ),
        migrations.AddField(
            model_name='workspace',
            name='plan_segment',
            field=models.CharField(blank=True, default='individual', max_length=32),
        ),
    ]
