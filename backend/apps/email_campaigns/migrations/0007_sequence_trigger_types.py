# Generated manually for Phase 2 sequence trigger expansion

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('email_campaigns', '0006_broadcast_throttle_recipients'),
    ]

    operations = [
        migrations.AlterField(
            model_name='emailsequence',
            name='trigger_type',
            field=models.CharField(
                choices=[
                    ('lead_created', 'Lead Created'),
                    ('lead_status_change', 'Lead Status Changed'),
                    ('lead_assigned', 'Lead Assigned'),
                    ('event_followup', 'Event Follow-up'),
                    ('manual_enrollment', 'Manual Enrollment'),
                ],
                default='lead_created',
                max_length=50,
            ),
        ),
    ]
