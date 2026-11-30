# Generated manually

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('leads', '0014_lead_connection_follow_up_sent_at'),
    ]

    operations = [
        migrations.AlterField(
            model_name='lead',
            name='source',
            field=models.CharField(
                choices=[
                    ('qr', 'QR Scan'),
                    ('ocr', 'Badge OCR'),
                    ('manual', 'Manual Entry'),
                    ('crm', 'CRM Sync'),
                    ('demo_booking', 'Demo Booking'),
                    ('csv', 'CSV Import'),
                    ('business_card', 'Business Card'),
                    ('form', 'Form'),
                ],
                max_length=20,
            ),
        ),
    ]
