from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ("categories", "0005_auto_20260515_1328"),
        ("events", "0024_event_objectives"),
    ]

    operations = [
        migrations.AddField(
            model_name="category",
            name="objective",
            field=models.ForeignKey(
                blank=True,
                help_text="Linked event objective for goals and mobile category sync.",
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="categories",
                to="events.eventobjective",
            ),
        ),
    ]
