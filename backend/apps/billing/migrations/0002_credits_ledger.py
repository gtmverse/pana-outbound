# Generated manually for workspace credits ledger

import uuid

import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('billing', '0001_chargebee_webhook_events'),
        ('workspaces', '0023_workspace_apollo_reveal_settings'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name='WorkspaceCreditBalance',
            fields=[
                (
                    'workspace',
                    models.OneToOneField(
                        on_delete=django.db.models.deletion.CASCADE,
                        primary_key=True,
                        related_name='credit_balance',
                        serialize=False,
                        to='workspaces.workspace',
                    ),
                ),
                (
                    'balance',
                    models.DecimalField(decimal_places=4, default=0, max_digits=14),
                ),
                (
                    'lifetime_debited',
                    models.DecimalField(decimal_places=4, default=0, max_digits=14),
                ),
                (
                    'lifetime_credited',
                    models.DecimalField(decimal_places=4, default=0, max_digits=14),
                ),
                ('updated_at', models.DateTimeField(auto_now=True)),
            ],
            options={
                'db_table': 'billing_workspace_credit_balances',
            },
        ),
        migrations.CreateModel(
            name='CreditLedgerEntry',
            fields=[
                (
                    'id',
                    models.UUIDField(
                        default=uuid.uuid4,
                        editable=False,
                        primary_key=True,
                        serialize=False,
                    ),
                ),
                (
                    'direction',
                    models.CharField(
                        choices=[('debit', 'Debit'), ('credit', 'Credit')],
                        default='debit',
                        max_length=16,
                    ),
                ),
                ('source', models.CharField(max_length=64)),
                ('feature', models.CharField(blank=True, default='', max_length=64)),
                ('raw_unit', models.CharField(blank=True, default='', max_length=32)),
                (
                    'raw_quantity',
                    models.DecimalField(decimal_places=6, default=0, max_digits=18),
                ),
                (
                    'multiplier',
                    models.DecimalField(decimal_places=6, default=0, max_digits=18),
                ),
                (
                    'credits',
                    models.DecimalField(decimal_places=4, default=0, max_digits=14),
                ),
                ('idempotency_key', models.CharField(max_length=255, unique=True)),
                (
                    'reference_type',
                    models.CharField(blank=True, default='', max_length=64),
                ),
                (
                    'reference_id',
                    models.CharField(blank=True, default='', max_length=64),
                ),
                ('metadata', models.JSONField(blank=True, default=dict)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                (
                    'user',
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name='credit_ledger_entries',
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
                (
                    'workspace',
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name='credit_ledger_entries',
                        to='workspaces.workspace',
                    ),
                ),
            ],
            options={
                'db_table': 'billing_credit_ledger_entries',
                'ordering': ['-created_at'],
            },
        ),
        migrations.AddIndex(
            model_name='creditledgerentry',
            index=models.Index(
                fields=['workspace', '-created_at'],
                name='credit_led_ws_created_idx',
            ),
        ),
        migrations.AddIndex(
            model_name='creditledgerentry',
            index=models.Index(
                fields=['workspace', 'source'],
                name='credit_led_ws_source_idx',
            ),
        ),
        migrations.AddIndex(
            model_name='creditledgerentry',
            index=models.Index(
                fields=['workspace', 'feature'],
                name='credit_led_ws_feature_idx',
            ),
        ),
    ]
