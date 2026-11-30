# Data migration: seed a default business card template for workspaces that have none.

from django.db import migrations


def forwards(apps, schema_editor):
    Workspace = apps.get_model("workspaces", "Workspace")
    BusinessCardTemplate = apps.get_model("users", "BusinessCardTemplate")

    from apps.users.services.default_business_card_template import (
        DEFAULT_TEMPLATE_COLORS,
        DEFAULT_ENABLED_FIELDS,
        DEFAULT_LAYOUT_ID,
        DEFAULT_TEMPLATE_LEAD_CAPTURE,
        DEFAULT_REQUIRED_FIELDS,
        DEFAULT_TEMPLATE_NAME,
    )

    for workspace in Workspace.objects.all():
        if BusinessCardTemplate.objects.filter(workspace=workspace).exists():
            continue
        BusinessCardTemplate.objects.create(
            workspace=workspace,
            name=DEFAULT_TEMPLATE_NAME,
            layout_id=DEFAULT_LAYOUT_ID,
            colors=dict(DEFAULT_TEMPLATE_COLORS),
            enabled_fields=list(DEFAULT_ENABLED_FIELDS),
            required_fields=list(DEFAULT_REQUIRED_FIELDS),
            field_labels={},
            is_active=True,
            content_alignment="left",
            lead_capture_config=dict(DEFAULT_TEMPLATE_LEAD_CAPTURE),
            sample_social_links=[],
            common_social_links=[],
            members_can_self_assign=False,
            virtual_background_config={},
            config_version=1,
        )


def backwards(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ("users", "0027_merge_0026_authprovider_and_authaudit"),
    ]

    operations = [
        migrations.RunPython(forwards, backwards),
    ]
