from django.db import migrations


class Migration(migrations.Migration):
    """Drop the orphaned `checkpoint_type` column.

    0018 added it, but the model never declared the field, so the column sat
    NOT NULL with no database default and every LinkedInConnectionAttempt
    insert (i.e. every "Add Account" click) failed.
    """

    dependencies = [
        ('linkedin_campaigns', '0018_linkedinconnectionattempt_checkpoint_type'),
    ]

    operations = [
        migrations.RunSQL(
            sql='ALTER TABLE linkedin_connection_attempts DROP COLUMN IF EXISTS checkpoint_type;',
            reverse_sql=migrations.RunSQL.noop,
            state_operations=[
                migrations.RemoveField(
                    model_name='linkedinconnectionattempt',
                    name='checkpoint_type',
                ),
            ],
        ),
    ]
