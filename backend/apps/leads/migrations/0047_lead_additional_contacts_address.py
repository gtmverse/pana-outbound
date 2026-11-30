# Generated manually — additional emails/phones + address on Lead

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("leads", "0046_leadcardscanitem_awaiting_upload"),
    ]

    operations = [
        migrations.AddField(
            model_name="lead",
            name="additional_emails",
            field=models.JSONField(blank=True, default=list),
        ),
        migrations.AddField(
            model_name="lead",
            name="additional_phones",
            field=models.JSONField(blank=True, default=list),
        ),
        migrations.AddField(
            model_name="lead",
            name="address",
            field=models.TextField(blank=True, default=""),
        ),
    ]
