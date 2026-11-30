# Generated manually for Stripe Billing migration

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('workspaces', '0024_workspace_is_whatsapp_enabled'),
    ]

    operations = [
        migrations.RenameField(
            model_name='workspace',
            old_name='chargebee_customer_id',
            new_name='stripe_customer_id',
        ),
        migrations.RenameField(
            model_name='workspace',
            old_name='chargebee_subscription_id',
            new_name='stripe_subscription_id',
        ),
        migrations.RenameField(
            model_name='workspace',
            old_name='billing_item_price_id',
            new_name='billing_price_id',
        ),
        migrations.AlterField(
            model_name='workspace',
            name='stripe_customer_id',
            field=models.CharField(blank=True, default='', max_length=128),
        ),
        migrations.AlterField(
            model_name='workspace',
            name='stripe_subscription_id',
            field=models.CharField(blank=True, default='', max_length=128),
        ),
        migrations.AddField(
            model_name='workspace',
            name='billing_currency',
            field=models.CharField(blank=True, default='', max_length=8),
        ),
    ]
