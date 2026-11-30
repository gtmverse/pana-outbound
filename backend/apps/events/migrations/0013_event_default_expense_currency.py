from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("events", "0012_merge_20260520_0710"),
    ]

    operations = [
        migrations.AddField(
            model_name="event",
            name="default_expense_currency",
            field=models.CharField(
                blank=True,
                help_text="Pre-selected currency for new expenses on this event",
                max_length=3,
                null=True,
            ),
        ),
    ]
