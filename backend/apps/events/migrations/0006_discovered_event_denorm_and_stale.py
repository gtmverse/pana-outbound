# Denormalised columns, STALE status, widened dedupe_key, conversion audit fields.

import django.db.models.deletion
import django.utils.timezone
from django.conf import settings
from django.db import migrations, models


def _make_dedupe_key(workspace_id, event_name, start_date):
    import re

    slug = re.sub(r"[^a-z0-9]+", "-", (event_name or "").lower()).strip("-")[:200]
    date_str = str(start_date) if start_date else "unknown"
    return f"{workspace_id}::{slug}::{date_str}"


def _parse_date(val):
    if not val:
        return None
    from datetime import date, datetime

    if isinstance(val, date):
        return val
    s = str(val).strip()[:10]
    try:
        return date.fromisoformat(s)
    except ValueError:
        pass
    for fmt in ("%d-%m-%Y", "%m/%d/%Y"):
        try:
            return datetime.strptime(str(val).strip(), fmt).date()
        except ValueError:
            continue
    return None


def backfill_denormalised(apps, schema_editor):
    DiscoveredEvent = apps.get_model("events", "DiscoveredEvent")
    per_ws_keys = {}

    for obj in DiscoveredEvent.objects.all().iterator(chunk_size=200):
        p = obj.payload or {}
        venue = p.get("venue") or {}
        name = (p.get("event_name") or "").strip() or "Untitled"
        sd = _parse_date(p.get("start_date")) or obj.start_date
        obj.event_name = name[:512]
        if not obj.start_date and sd:
            obj.start_date = sd
        ed = _parse_date(p.get("end_date"))
        if not obj.end_date and ed:
            obj.end_date = ed
        obj.region = (str(venue.get("region") or p.get("region") or obj.region or ""))[
            :64
        ]
        obj.category = str(p.get("category") or getattr(obj, "category", "") or "")[
            :255
        ]
        obj.event_type = str(p.get("event_type") or "")[:128]
        obj.city = str(venue.get("city") or "")[:128]
        obj.country = str(venue.get("country") or "")[:128]

        key = _make_dedupe_key(obj.workspace_id, name, sd)
        ws = str(obj.workspace_id)
        per_ws_keys.setdefault(ws, set())
        if key in per_ws_keys[ws]:
            key = f"{key}::{str(obj.id)[:8]}"
        per_ws_keys[ws].add(key)
        obj.dedupe_key = key[:512]

        obj.save(
            update_fields=[
                "event_name",
                "start_date",
                "end_date",
                "dedupe_key",
                "region",
                "category",
                "event_type",
                "city",
                "country",
            ]
        )


class Migration(migrations.Migration):

    dependencies = [
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
        ("events", "0005_discovered_events"),
    ]

    operations = [
        migrations.RenameField(
            model_name="discoveredevent",
            old_name="category_hint",
            new_name="category",
        ),
        migrations.AlterField(
            model_name="discoveredevent",
            name="dedupe_key",
            field=models.CharField(db_index=True, max_length=512),
        ),
        migrations.AddField(
            model_name="discoveredevent",
            name="event_name",
            field=models.CharField(blank=True, db_index=True, default="", max_length=512),
        ),
        migrations.AddField(
            model_name="discoveredevent",
            name="event_type",
            field=models.CharField(blank=True, default="", max_length=128),
        ),
        migrations.AddField(
            model_name="discoveredevent",
            name="city",
            field=models.CharField(blank=True, default="", max_length=128),
        ),
        migrations.AddField(
            model_name="discoveredevent",
            name="country",
            field=models.CharField(blank=True, default="", max_length=128),
        ),
        migrations.AddField(
            model_name="discoveredevent",
            name="schema_version",
            field=models.PositiveSmallIntegerField(default=1),
        ),
        migrations.AddField(
            model_name="discoveredevent",
            name="staleness_count",
            field=models.PositiveSmallIntegerField(default=0),
        ),
        migrations.AddField(
            model_name="discoveredevent",
            name="data_freshness_date",
            field=models.DateField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="discoveredevent",
            name="converted_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="discoveredevent",
            name="converted_by",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="+",
                to=settings.AUTH_USER_MODEL,
            ),
        ),
        migrations.AlterField(
            model_name="discoveredevent",
            name="fetched_at",
            field=models.DateTimeField(default=django.utils.timezone.now),
        ),
        migrations.AlterField(
            model_name="discoveredevent",
            name="status",
            field=models.CharField(
                choices=[
                    ("suggested", "Suggested"),
                    ("stale", "Stale"),
                    ("converted", "Converted"),
                ],
                db_index=True,
                default="suggested",
                max_length=20,
            ),
        ),
        migrations.RunPython(backfill_denormalised, migrations.RunPython.noop),
        migrations.AddIndex(
            model_name="discoveredevent",
            index=models.Index(
                fields=["workspace", "icp_fit_score"], name="evdisc_ws_score_idx"
            ),
        ),
        migrations.AddIndex(
            model_name="discoveredevent",
            index=models.Index(fields=["workspace", "region"], name="evdisc_ws_region_idx"),
        ),
    ]
