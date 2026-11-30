from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('conversations', '0013_lead_fill_added_outcome'),
    ]

    operations = [
        migrations.AddField(
            model_name='conversation',
            name='card_image_s3_key',
            field=models.CharField(blank=True, default='', max_length=500),
        ),
        migrations.AddField(
            model_name='conversation',
            name='card_image_content_type',
            field=models.CharField(blank=True, default='', max_length=50),
        ),
        migrations.AddField(
            model_name='conversation',
            name='card_scan',
            field=models.JSONField(blank=True, default=dict, help_text='Cached OCR of the card: {fields, method, confidence, scanned_at}. Empty until scanned; cleared when a new card image replaces the old one, so a rescan is never billed twice.'),
        ),
        migrations.AddField(
            model_name='conversation',
            name='card_attachment_id',
            field=models.UUIDField(blank=True, help_text='The lead Attachment this card was copied into (Business cards folder). Plain UUID like lead_note_id; reset when the conversation is linked to another lead.', null=True),
        ),
    ]
