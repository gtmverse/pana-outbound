# Merge parallel leads leaves: demobooking mode + card scan capture fields

from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ("leads", "0048_alter_demobooking_mode"),
        ("leads", "0050_leadcardscanitem_capture_fields"),
    ]

    operations = []
