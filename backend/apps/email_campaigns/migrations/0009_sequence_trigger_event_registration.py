from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('email_campaigns', '0008_sequence_trigger_audience'),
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
                    ('event_registration', 'Event Registration'),
                    ('audience', 'Audience / list'),
                    ('manual_enrollment', 'Manual Enrollment'),
                ],
                default='lead_created',
                max_length=50,
            ),
        ),
    ]
