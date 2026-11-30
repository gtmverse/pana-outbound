from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("events", "0008_alter_discoveredevent_options_and_more"),
    ]

    operations = [
        migrations.AddField(
            model_name="event",
            name="landing_page",
            field=models.JSONField(
                blank=True,
                default=dict,
                help_text=(
                    "Keys: enabled, registration_form_id, welcome_message, "
                    "show_attendee_list, show_view_count"
                ),
            ),
        ),
        migrations.AddField(
            model_name="event",
            name="landing_page_view_count",
            field=models.PositiveIntegerField(default=0),
        ),
    ]
