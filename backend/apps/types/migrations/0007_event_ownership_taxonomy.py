"""Seed ownership-based event types/subtypes; mark legacy taxonomy for backward compat."""

from django.db import migrations

MEETUP_SUBTYPES = [
    "Executive Dinner",
    "Roundtable",
    "Networking Meetup",
    "Community Meetup",
    "Workshop",
    "User Group",
    "Breakfast Event",
    "Lunch & Learn",
    "VIP Customer Event",
]

FULL_EVENT_SUBTYPES = [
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

LEGACY_TYPE_NAMES = [
    "Physical / In-person",
    "Virtual",
    "Hybrid",
]

OWNED_TYPES = [
    {
        "name": "Meetup",
        "description": "Small-format owned events.",
        "metadata": {
            "ownership": "owned",
            "sort_order": 1,
            "format_key": "meetup",
        },
        "subtypes": MEETUP_SUBTYPES,
    },
    {
        "name": "Full Event",
        "description": "Large-format owned events.",
        "metadata": {
            "ownership": "owned",
            "sort_order": 2,
            "format_key": "full_event",
        },
        "subtypes": FULL_EVENT_SUBTYPES,
    },
    {
        "name": "Webinar",
        "description": "Online owned events.",
        "metadata": {
            "ownership": "owned",
            "sort_order": 3,
            "format_key": "webinar",
            "coming_soon": True,
        },
        "subtypes": [],
    },
]

SPONSORED_TYPES = [
    {
        "name": "In-person",
        "description": "Sponsored in-person events.",
        "metadata": {
            "ownership": "sponsored",
            "sort_order": 1,
            "format_key": "in_person",
        },
        "subtypes": FULL_EVENT_SUBTYPES,
    },
    {
        "name": "Sponsored Virtual",
        "description": "Sponsored virtual events.",
        "metadata": {
            "ownership": "sponsored",
            "sort_order": 2,
            "format_key": "virtual",
            "label": "Virtual",
        },
        "subtypes": FULL_EVENT_SUBTYPES,
    },
    {
        "name": "Sponsored Hybrid",
        "description": "Sponsored hybrid events.",
        "metadata": {
            "ownership": "sponsored",
            "sort_order": 3,
            "format_key": "hybrid",
            "label": "Hybrid",
        },
        "subtypes": FULL_EVENT_SUBTYPES,
    },
]


def _merge_metadata(obj, updates):
    meta = dict(obj.metadata or {})
    meta.update(updates)
    obj.metadata = meta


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


def _create_taxonomy_types(EventType, EventSubType, type_defs):
    for data in type_defs:
        event_type, created = EventType.objects.get_or_create(
            name=data["name"],
            workspace=None,
            defaults={
                "description": data.get("description", ""),
                "is_system_default": True,
                "is_active": True,
                "metadata": data["metadata"],
            },
        )
        if not created:
            event_type.description = data.get("description", "")
            event_type.is_system_default = True
            event_type.is_active = True
            _merge_metadata(event_type, data["metadata"])
            event_type.save()

        subtype_objs = [
            _get_or_create_subtype(EventSubType, name)
            for name in data.get("subtypes", [])
        ]
        event_type.subtypes.set(subtype_objs)


def apply_taxonomy(apps, schema_editor):
    EventType = apps.get_model("types", "EventType")
    EventSubType = apps.get_model("types", "EventSubType")

    for name in LEGACY_TYPE_NAMES:
        event_type = EventType.objects.filter(
            name=name,
            workspace__isnull=True,
        ).first()
        if event_type:
            _merge_metadata(event_type, {"legacy": True})
            event_type.save(update_fields=["metadata"])

    _create_taxonomy_types(EventType, EventSubType, OWNED_TYPES)
    _create_taxonomy_types(EventType, EventSubType, SPONSORED_TYPES)


def reverse_taxonomy(apps, schema_editor):
    EventType = apps.get_model("types", "EventType")
    new_names = [t["name"] for t in OWNED_TYPES + SPONSORED_TYPES]
    EventType.objects.filter(
        name__in=new_names,
        workspace__isnull=True,
        is_system_default=True,
    ).delete()

    for name in LEGACY_TYPE_NAMES:
        event_type = EventType.objects.filter(
            name=name,
            workspace__isnull=True,
        ).first()
        if event_type:
            meta = dict(event_type.metadata or {})
            meta.pop("legacy", None)
            event_type.metadata = meta
            event_type.save(update_fields=["metadata"])


class Migration(migrations.Migration):

    dependencies = [
        ("types", "0006_auto_20260515_1328"),
    ]

    operations = [
        migrations.RunPython(apply_taxonomy, reverse_taxonomy),
    ]
