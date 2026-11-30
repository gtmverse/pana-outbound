# Generated manually for Chargebee billing fields on Workspace

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('workspaces', '0011_workspace_domain_access_settings'),
    ]

    operations = [
        migrations.AddField(
            model_name='workspace',
            name='billing_item_price_id',
            field=models.CharField(blank=True, default='', max_length=255),
        ),
        migrations.AddField(
            model_name='workspace',
            name='chargebee_customer_id',
            field=models.CharField(blank=True, default='', max_length=64),
        ),
        migrations.AddField(
            model_name='workspace',
            name='chargebee_subscription_id',
            field=models.CharField(blank=True, default='', max_length=64),
        ),
        migrations.AddField(
            model_name='workspace',
            name='subscription_current_period_end',
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name='workspace',
            name='subscription_status',
            field=models.CharField(blank=True, default='', max_length=32),
        ),
        migrations.AddField(
            model_name='workspace',
            name='subscription_trial_end',
            field=models.DateTimeField(blank=True, null=True),
        ),
    ]
