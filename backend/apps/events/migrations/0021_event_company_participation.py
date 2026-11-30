from django.db import migrations, models


def backfill_sponsored_participation(apps, schema_editor):
    Event = apps.get_model("events", "Event")
    default = {
        "attend": True,
        "sponsor_exhibit": False,
        "speak": False,
        "sponsor_tier": "",
        "booth_number": "",
        "session_title": "",
        "speaker_name": "",
    }
    for event in Event.objects.iterator(chunk_size=500):
        custom = event.custom_fields_data if isinstance(event.custom_fields_data, dict) else {}
        if custom.get("event_participation") == "owned":
            continue
        current = event.company_participation if isinstance(event.company_participation, dict) else {}
        if any(current.get(k) for k in ("attend", "sponsor_exhibit", "speak")):
            continue
        event.company_participation = default
        event.save(update_fields=["company_participation"])


class Migration(migrations.Migration):

    dependencies = [
        ("events", "0020_event_tags"),
    ]

    operations = [
        migrations.AddField(
            model_name="event",
            name="company_participation",
            field=models.JSONField(
                blank=True,
                default=dict,
                help_text=(
                    "How the workspace participates at sponsored events: "
                    "attend, sponsor_exhibit, speak (+ optional detail fields)."
                ),
            ),
        ),
        migrations.RunPython(backfill_sponsored_participation, migrations.RunPython.noop),
    ]
