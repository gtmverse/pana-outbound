from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('workspaces', '0026_workspace_plan_tier'),
    ]

    operations = [
        migrations.AddField(
            model_name='workspace',
            name='billing_source',
            field=models.CharField(
                blank=True,
                choices=[
                    ('', 'None'),
                    ('stripe', 'Stripe'),
                    ('revenuecat', 'RevenueCat'),
                ],
                default='',
                help_text='Which system currently owns subscription state for this workspace.',
                max_length=32,
            ),
        ),
        migrations.AddField(
            model_name='workspace',
            name='subscription_auto_renew',
            field=models.BooleanField(default=True),
        ),
        migrations.AddField(
            model_name='workspace',
            name='revenuecat_app_user_id',
            field=models.CharField(blank=True, default='', max_length=128),
        ),
    ]
