"""Enable sponsored Virtual / Hybrid types and attach subtypes."""

from django.db import migrations

SPONSORED_FORMAT_SUBTYPES = [
    "Conference",
    "Trade Show",
    "Summit",
    "Expo",
    "User Conference",
    "Roadshow",
    "Field Event",
    "Partner Conference",
    "Customer Conference",
]

SPONSORED_FORMATS = (
    {
        "name": "Sponsored Virtual",
        "format_key": "virtual",
        "label": "Virtual",
        "sort_order": 2,
    },
    {
        "name": "Sponsored Hybrid",
        "format_key": "hybrid",
        "label": "Hybrid",
        "sort_order": 3,
    },
)


def _get_or_create_subtype(EventSubType, name):
    subtype, created = EventSubType.objects.get_or_create(
        name=name,
        workspace=None,
        defaults={
            "description": "",
            "is_system_default": True,
            "is_active": True,
        },
    )
    if not created:
        subtype.is_system_default = True
        subtype.is_active = True
        subtype.save(update_fields=["is_system_default", "is_active"])
    return subtype


def enable_formats(apps, schema_editor):
    EventType = apps.get_model("types", "EventType")
    EventSubType = apps.get_model("types", "EventSubType")

    subtype_objs = [
        _get_or_create_subtype(EventSubType, name)
        for name in SPONSORED_FORMAT_SUBTYPES
    ]

    for spec in SPONSORED_FORMATS:
        event_type = EventType.objects.filter(
            name=spec["name"],
            workspace__isnull=True,
        ).first()
        if not event_type:
            continue

        meta = dict(event_type.metadata or {})
        meta.update(
            {
                "ownership": "sponsored",
                "sort_order": spec["sort_order"],
                "format_key": spec["format_key"],
                "label": spec["label"],
            }
        )
        meta.pop("coming_soon", None)
        event_type.metadata = meta
        event_type.is_active = True
        event_type.is_system_default = True
        event_type.save(
            update_fields=["metadata", "is_active", "is_system_default"]
        )
        event_type.subtypes.set(subtype_objs)


def reverse_formats(apps, schema_editor):
    EventType = apps.get_model("types", "EventType")
    for spec in SPONSORED_FORMATS:
        event_type = EventType.objects.filter(
            name=spec["name"],
            workspace__isnull=True,
        ).first()
        if not event_type:
            continue
        meta = dict(event_type.metadata or {})
        meta["coming_soon"] = True
        event_type.metadata = meta
        event_type.save(update_fields=["metadata"])
        event_type.subtypes.clear()


class Migration(migrations.Migration):

    dependencies = [
        ("types", "0007_event_ownership_taxonomy"),
    ]

    operations = [
        migrations.RunPython(enable_formats, reverse_formats),
    ]
