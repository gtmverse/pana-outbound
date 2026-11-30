# Seed default touchpoint types for existing workspaces

from django.db import migrations


DEFAULT_TOUCHPOINT_TYPES = (
    {"name": "Booth", "slug": "booth", "description": "Exhibition booth", "color": "#16A34A", "sort_order": 10},
    {
        "name": "Speaking Session",
        "slug": "speaking-session",
        "description": "Thought leadership / speaking slot",
        "color": "#EA580C",
        "sort_order": 20,
    },
    {
        "name": "Demo Room",
        "slug": "demo-room",
        "description": "Product experience / demo space",
        "color": "#2563EB",
        "sort_order": 30,
    },
    {
        "name": "Solution Pavilion",
        "slug": "solution-pavilion",
        "description": "Pavilion or large exhibit area",
        "color": "#7C3AED",
        "sort_order": 40,
    },
    {
        "name": "Coffee Shop Branding",
        "slug": "coffee-shop-branding",
        "description": "Brand activation at coffee / cafe",
        "color": "#92400E",
        "sort_order": 50,
    },
    {
        "name": "Key Card Branding",
        "slug": "key-card-branding",
        "description": "Hotel key-card or badge branding",
        "color": "#9333EA",
        "sort_order": 60,
    },
    {
        "name": "Entrance Branding",
        "slug": "entrance-branding",
        "description": "Entrance / wayfinding branding",
        "color": "#DB2777",
        "sort_order": 70,
    },
    {
        "name": "Executive Dinner",
        "slug": "executive-dinner",
        "description": "Hospitality dinner",
        "color": "#B45309",
        "sort_order": 80,
    },
    {
        "name": "Roundtable",
        "slug": "roundtable",
        "description": "Invitation roundtable",
        "color": "#0D9488",
        "sort_order": 90,
    },
    {
        "name": "Networking Lounge",
        "slug": "networking-lounge",
        "description": "Lounge / hospitality networking",
        "color": "#0891B2",
        "sort_order": 100,
    },
    {
        "name": "Workshop",
        "slug": "workshop",
        "description": "Education workshop",
        "color": "#4F46E5",
        "sort_order": 110,
    },
    {
        "name": "After Party",
        "slug": "after-party",
        "description": "Networking after party",
        "color": "#E11D48",
        "sort_order": 120,
    },
    {
        "name": "Landing Page",
        "slug": "landing-page",
        "description": "Digital landing-page touchpoint",
        "color": "#64748B",
        "sort_order": 130,
    },
    {
        "name": "Email Campaign",
        "slug": "email-campaign",
        "description": "Email campaign touchpoint",
        "color": "#475569",
        "sort_order": 140,
    },
    {
        "name": "Meeting",
        "slug": "meeting",
        "description": "Scheduled meeting touchpoint",
        "color": "#334155",
        "sort_order": 150,
    },
    {
        "name": "Other",
        "slug": "other",
        "description": "Custom or unclassified touchpoint",
        "color": "#6B7280",
        "sort_order": 200,
    },
)


def seed_touchpoint_types(apps, schema_editor):
    Workspace = apps.get_model("workspaces", "Workspace")
    TouchpointType = apps.get_model("events", "TouchpointType")

    for workspace in Workspace.objects.all().iterator():
        for spec in DEFAULT_TOUCHPOINT_TYPES:
            TouchpointType.objects.get_or_create(
                workspace=workspace,
                name=spec["name"],
                defaults={
                    "slug": spec["slug"],
                    "description": spec["description"],
                    "color": spec["color"],
                    "sort_order": spec["sort_order"],
                    "is_active": True,
                    "is_default": True,
                },
            )


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ("events", "0028_event_activations_touchpoint_types"),
        ("workspaces", "0001_initial"),
    ]

    operations = [
        migrations.RunPython(seed_touchpoint_types, noop_reverse),
    ]
