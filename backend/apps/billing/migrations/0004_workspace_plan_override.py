import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('billing', '0003_stripe_webhook_events'),
        ('workspaces', '0026_workspace_plan_tier'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name='WorkspacePlanOverride',
            fields=[
                (
                    'workspace',
                    models.OneToOneField(
                        on_delete=django.db.models.deletion.CASCADE,
                        primary_key=True,
                        related_name='plan_override',
                        serialize=False,
                        to='workspaces.workspace',
                    ),
                ),
                ('enabled', models.BooleanField(default=True)),
                (
                    'effective_plan_tier',
                    models.CharField(blank=True, default='', max_length=64),
                ),
                ('feature_overrides', models.JSONField(blank=True, default=dict)),
                ('limit_overrides', models.JSONField(blank=True, default=dict)),
                ('notes', models.TextField(blank=True, default='')),
                ('expires_at', models.DateTimeField(blank=True, null=True)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                (
                    'updated_by',
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name='workspace_plan_overrides_updated',
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
            ],
            options={
                'db_table': 'billing_workspace_plan_overrides',
            },
        ),
    ]
