from collections import defaultdict

from django.db import migrations

from apps.workspaces.services.icp_options import (
    COMPANY_PROFILE_FIELD_OPTION_TYPES,
    CREATABLE_TYPES,
    InvalidOptionValue,
    PROFILE_FIELD_OPTION_TYPES,
    clean_option_value,
    normalize_option_value,
    seed_system_options,
)


def seed_and_backfill(apps, schema_editor):
    """
    Seed the system dropdown values (formerly hardcoded in the frontend), then
    copy every value already saved on ICP / company profiles into its
    workspace's dropdown so existing choices stay selectable.
    """
    Option = apps.get_model("workspaces", "WorkspaceICPOption")
    Profile = apps.get_model("workspaces", "WorkspaceICPProfile")
    CompanyProfile = apps.get_model("workspaces", "WorkspaceCompanyProfile")

    seed_system_options(Option)
    system = set(
        Option.objects.filter(workspace__isnull=True).values_list("type", "normalized_value")
    )

    wanted = defaultdict(dict)  # (workspace_id, type) -> {normalized: value}

    def add(workspace_id, option_type, raw):
        if option_type not in CREATABLE_TYPES:
            return
        try:
            value = clean_option_value(option_type, raw)
        except InvalidOptionValue:
            return
        key = normalize_option_value(value)
        if (option_type, key) not in system:
            wanted[(workspace_id, option_type)].setdefault(key, value)

    for profile in Profile.objects.all().iterator():
        for field, option_type in PROFILE_FIELD_OPTION_TYPES.items():
            for raw in getattr(profile, field, None) or []:
                add(profile.workspace_id, option_type, raw)

    for company in CompanyProfile.objects.all().iterator():
        for field, option_type in COMPANY_PROFILE_FIELD_OPTION_TYPES.items():
            raw = getattr(company, field, "") or ""
            if raw.strip():
                add(company.workspace_id, option_type, raw)

    rows = [
        Option(
            workspace_id=workspace_id,
            type=option_type,
            value=value,
            normalized_value=key,
        )
        for (workspace_id, option_type), values in wanted.items()
        for key, value in values.items()
    ]
    Option.objects.bulk_create(rows, batch_size=500, ignore_conflicts=True)


class Migration(migrations.Migration):

    dependencies = [
        ("workspaces", "0030_icp_options"),
    ]

    operations = [
        migrations.RunPython(seed_and_backfill, migrations.RunPython.noop),
    ]
