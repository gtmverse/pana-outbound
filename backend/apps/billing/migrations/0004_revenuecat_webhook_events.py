from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('billing', '0003_stripe_webhook_events'),
    ]

    operations = [
        migrations.CreateModel(
            name='RevenueCatWebhookEvent',
            fields=[
                ('id', models.CharField(max_length=255, primary_key=True, serialize=False)),
                ('event_type', models.CharField(db_index=True, max_length=128)),
                ('received_at', models.DateTimeField(auto_now_add=True)),
            ],
            options={
                'db_table': 'billing_revenuecat_webhook_events',
                'ordering': ['-received_at'],
            },
        ),
    ]
