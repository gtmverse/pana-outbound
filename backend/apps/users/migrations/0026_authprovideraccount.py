import uuid

from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ('users', '0025_user_account_deletion_otp_purpose'),
    ]

    operations = [
        migrations.CreateModel(
            name='AuthProviderAccount',
            fields=[
                ('id', models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ('provider', models.CharField(choices=[('google', 'Google')], max_length=32)),
                (
                    'provider_account_id',
                    models.CharField(
                        help_text='Provider-specific stable user id (e.g. Google "sub").',
                        max_length=255,
                    ),
                ),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                (
                    'user',
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name='auth_provider_accounts',
                        to='users.user',
                    ),
                ),
            ],
            options={
                'db_table': 'auth_provider_accounts',
            },
        ),
        migrations.AddIndex(
            model_name='authprovideraccount',
            index=models.Index(fields=['user', 'provider'], name='auth_prov_user_prov_idx'),
        ),
        migrations.AddConstraint(
            model_name='authprovideraccount',
            constraint=models.UniqueConstraint(
                fields=('provider', 'provider_account_id'),
                name='uniq_auth_provider_account',
            ),
        ),
    ]
