from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        # Lead source choices are independent of demo mode; depend on the
        # demo-booking 0028 only so DBs that applied 0029 before mode 0028
        # stay consistent. Mode 0028 remains a parallel migration from 0027.
        ("leads", "0028_demobooking_calendly_event_type_uri"),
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
                    ("calendly", "Calendly"),
                    ("google_meet", "Google Meet"),
                    ("csv", "CSV Import"),
                    ("business_card", "Business Card"),
                    ("form", "Form"),
                    ("knowlarity", "Knowlarity Call"),
                    ("pre_event_signal", "Pre-Event Signal"),
                    ("pipedrive", "Pipedrive CRM"),
                    ("salesforce", "Salesforce CRM"),
                ],
                max_length=20,
            ),
        ),
    ]
