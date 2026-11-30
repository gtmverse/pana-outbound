"""Refresh system Sales Rep / Event Manager permissions to new presets.

Sales Rep: lead create/edit, event-scoped lead create/edit, event-scoped
expense read/create (aligned with global expenses).
Event Manager: budget create.
"""

from django.db import migrations

from apps.roles.permissions_defaults import get_default_permissions_for_role

ROLE_NAMES = ("sales_rep", "event_manager")


def forwards(apps, schema_editor):
    Role = apps.get_model("roles", "Role")
    for role in Role.objects.filter(
        is_system_role=True,
        is_active=True,
        name__in=ROLE_NAMES,
    ):
        role.permissions = get_default_permissions_for_role(role.name)
        role.save(update_fields=["permissions", "updated_at"])


def backwards(apps, schema_editor):
    """No-op: previous JSON cannot be reconstructed reliably."""
    pass


class Migration(migrations.Migration):

    dependencies = [
        ("roles", "0001_initial"),
    ]

    operations = [
        migrations.RunPython(forwards, backwards),
    ]
