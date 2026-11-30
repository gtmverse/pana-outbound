# Generated manually for Stripe webhook event store

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('billing', '0002_credits_ledger'),
    ]

    operations = [
        migrations.CreateModel(
            name='StripeWebhookEvent',
            fields=[
                ('id', models.CharField(max_length=255, primary_key=True, serialize=False)),
                ('event_type', models.CharField(db_index=True, max_length=128)),
                ('received_at', models.DateTimeField(auto_now_add=True)),
            ],
            options={
                'db_table': 'billing_stripe_webhook_events',
                'ordering': ['-received_at'],
            },
        ),
        migrations.DeleteModel(
            name='ChargebeeWebhookEvent',
        ),
    ]
