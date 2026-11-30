# Generated manually — link leads captured from public business-card forms.

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("users", "0013_business_card_editor_phase1"),
        ("leads", "0011_lead_team"),
    ]

    operations = [
        migrations.AddField(
            model_name="lead",
            name="business_card",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=models.SET_NULL,
                related_name="captured_leads",
                to="users.businesscard",
            ),
        ),
    ]
