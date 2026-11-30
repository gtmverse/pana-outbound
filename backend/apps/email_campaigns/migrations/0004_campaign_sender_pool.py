from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('email_campaigns', '0003_sequence_sender_pool'),
    ]

    operations = [
        migrations.AddField(
            model_name='emailcampaign',
            name='sender_pool',
            field=models.JSONField(
                blank=True,
                default=list,
                help_text='Weighted mailbox pool: [{mailbox_id, weight}, ...]',
            ),
        ),
    ]
