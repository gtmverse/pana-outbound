from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("leads", "0024_person_linkedin_url"),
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
                    ("pipedrive", "Pipedrive CRM"),
                ],
                max_length=20,
            ),
        ),
    ]
