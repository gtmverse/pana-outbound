# Generated manually for pre_event_signal lead source

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("leads", "0022_rename_leads_workspa_captur_idx_leads_workspa_29320e_idx_and_more"),
    ]

    operations = [
        migrations.AlterField(
            model_name="lead",
            name="source",
            field=models.CharField(
                choices=[
                    ("qr", "QR Scan"),
                    ("ocr", "Badge OCR"),
                    ("manual", "Manual Entry"),
                    ("crm", "CRM Sync"),
                    ("demo_booking", "Demo Booking"),
                    ("csv", "CSV Import"),
                    ("business_card", "Business Card"),
                    ("form", "Form"),
                    ("knowlarity", "Knowlarity Call"),
                    ("pre_event_signal", "Pre-Event Signal"),
                ],
                max_length=20,
            ),
        ),
    ]
