# Generated manually

from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
        ('workspaces', '0022_workspace_deletion_scheduled'),
        ('notifications', '0004_remove_notification_metadata'),
    ]

    operations = [
        migrations.CreateModel(
            name='NotificationUserSettings',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('daily_digest_enabled', models.BooleanField(default=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('user', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='notification_user_settings', to=settings.AUTH_USER_MODEL)),
                ('workspace', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='notification_user_settings', to='workspaces.workspace')),
            ],
            options={
                'db_table': 'notification_user_settings',
                'unique_together': {('user', 'workspace')},
            },
        ),
    ]
