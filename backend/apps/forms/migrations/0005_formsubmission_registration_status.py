from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("forms", "0004_form_ai_chat_history"),
    ]

    operations = [
        migrations.AddField(
            model_name="formsubmission",
            name="registration_status",
            field=models.CharField(
                choices=[
                    ("confirmed", "Confirmed"),
                    ("awaiting_payment", "Awaiting payment"),
                    ("payment_failed", "Payment failed"),
                    ("cancelled", "Cancelled"),
                ],
                db_index=True,
                default="confirmed",
                help_text="Gates lead conversion and attendee pass until payment succeeds.",
                max_length=32,
            ),
        ),
    ]
