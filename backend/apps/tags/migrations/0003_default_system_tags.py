from django.db import migrations

DEFAULT_TAGS = [
    {"title": "VIP", "description": "Important prospect.", "color": "#8B5CF6"},
    {"title": "Urgent", "description": "Needs quick action.", "color": "#EF4444"},
    {"title": "Decision Maker", "description": "Key decision contact.", "color": "#3B82F6"},
    {"title": "High Priority", "description": "Important business lead.", "color": "#F97316"},
    {"title": "Partner", "description": "Business partner.", "color": "#10B981"},
    {"title": "Investor", "description": "Investor contact.", "color": "#F59E0B"},
    {"title": "Champion", "description": "Internal advocate at the account.", "color": "#06B6D4"},
    {"title": "Competitor Customer", "description": "Uses a competitor today.", "color": "#EC4899"},
]


def create_default_tags(apps, schema_editor):
    Tag = apps.get_model("tags", "Tag")
    for data in DEFAULT_TAGS:
        Tag.objects.update_or_create(
            title=data["title"],
            workspace=None,
            defaults={"description": data["description"], "color": data["color"], "is_system_default": True},
        )


def remove_default_tags(apps, schema_editor):
    Tag = apps.get_model("tags", "Tag")
    Tag.objects.filter(workspace__isnull=True, title__in=[t["title"] for t in DEFAULT_TAGS]).delete()


class Migration(migrations.Migration):
    dependencies = [("tags", "0002_initial")]
    operations = [migrations.RunPython(create_default_tags, remove_default_tags)]
