from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ("attachments", "0002_attachment_workspace"),
        ("leads", "0039_lead_asset_group"),
    ]

    operations = [
        migrations.AddField(
            model_name="attachment",
            name="lead_asset_group",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.CASCADE,
                related_name="attachments",
                to="leads.leadassetgroup",
            ),
        ),
    ]
