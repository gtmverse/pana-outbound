"""Move workspaces to the three outbound roles: admin, member, viewer.

Event Manager and Sales Rep become Member; Finance becomes Viewer. The old
role rows are deactivated and Member rows are created where missing.
"""
from django.db import migrations

LEGACY_ROLE_MAP = {"event_manager": "member", "sales_rep": "member", "finance": "viewer"}
ROLES = ("admin", "member", "viewer")
DESCRIPTIONS = {
    "admin": "Full access, including mailboxes, plan & credits, agent settings and members.",
    "member": "Runs outbound day to day: segments, prospects, replies and meetings.",
    "viewer": "Can see everything, but can't change anything.",
}


def forwards(apps, schema_editor):
    from apps.roles.permissions_defaults import get_default_permissions_for_role

    Membership = apps.get_model("workspaces", "WorkspaceMembership")
    Role = apps.get_model("roles", "Role")
    Workspace = apps.get_model("workspaces", "Workspace")

    for old, new in LEGACY_ROLE_MAP.items():
        Membership.objects.filter(role=old).update(role=new)
    # Anything else unknown (custom roles) falls back to viewer.
    Membership.objects.exclude(role__in=ROLES).update(role="viewer")

    Role.objects.exclude(name__in=ROLES).update(is_active=False)
    for workspace in Workspace.objects.all():
        for name in ROLES:
            role = Role.objects.filter(workspace=workspace, name=name).first()
            values = {
                "description": DESCRIPTIONS[name],
                "permissions": get_default_permissions_for_role(name),
                "is_system_role": True,
                "is_active": True,
            }
            if role:
                for key, value in values.items():
                    setattr(role, key, value)
                role.save()
            else:
                Role.objects.create(workspace=workspace, name=name, **values)


class Migration(migrations.Migration):
    dependencies = [
        ("roles", "0002_initial"),
        ("workspaces", "0002_seed_icp_options"),
    ]

    operations = [migrations.RunPython(forwards, migrations.RunPython.noop)]
