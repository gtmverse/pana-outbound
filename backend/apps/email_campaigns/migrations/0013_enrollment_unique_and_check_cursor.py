from django.db import migrations, models


def dedupe_sequence_enrollments(apps, schema_editor):
    SequenceEnrollment = apps.get_model('email_campaigns', 'SequenceEnrollment')
    status_rank = {
        'active': 0,
        'paused': 1,
        'replied': 2,
        'completed': 3,
        'unsubscribed': 4,
        'bounced': 5,
        'failed': 6,
    }
    seen = {}
    drop_ids = []
    qs = SequenceEnrollment.objects.order_by('sequence_id', 'lead_id', 'enrolled_at', 'id')
    for row in qs.iterator(chunk_size=500):
        key = (row.sequence_id, row.lead_id)
        current = seen.get(key)
        if current is None:
            seen[key] = row
            continue
        current_rank = status_rank.get(current.status, 99)
        row_rank = status_rank.get(row.status, 99)
        if row_rank < current_rank:
            drop_ids.append(current.id)
            seen[key] = row
        else:
            drop_ids.append(row.id)
    if drop_ids:
        SequenceEnrollment.objects.filter(id__in=drop_ids).delete()


class Migration(migrations.Migration):

    atomic = False

    dependencies = [
        ('email_campaigns', '0012_email_reply'),
    ]

    operations = [
        migrations.AddField(
            model_name='sequenceenrollment',
            name='last_engagement_check_at',
            field=models.DateTimeField(
                blank=True,
                help_text='Last reply/bounce inbox check (fair-queue cursor).',
                null=True,
            ),
        ),
        migrations.RunPython(dedupe_sequence_enrollments, migrations.RunPython.noop),
        migrations.RemoveIndex(
            model_name='sequenceenrollment',
            name='email_seq_e_seq_lead_idx',
        ),
        migrations.AddIndex(
            model_name='sequenceenrollment',
            index=models.Index(
                fields=['last_engagement_check_at', 'last_sent_at'],
                name='email_seq_e_eng_chk_idx',
            ),
        ),
        migrations.AddConstraint(
            model_name='sequenceenrollment',
            constraint=models.UniqueConstraint(
                fields=('sequence', 'lead'),
                name='unique_sequence_lead_enrollment',
            ),
        ),
    ]
