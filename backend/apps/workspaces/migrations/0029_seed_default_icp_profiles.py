from django.db import migrations


def _dedupe(values):
    seen, out = set(), []
    for v in values or []:
        s = str(v or "").strip()
        if s and s.lower() not in seen:
            seen.add(s.lower())
            out.append(s)
    return out


def seed_default_profiles(apps, schema_editor):
    """Create a default ICP profile for every workspace that already has ICP config."""
    WorkspaceICPConfig = apps.get_model("workspaces", "WorkspaceICPConfig")
    WorkspaceICPProfile = apps.get_model("workspaces", "WorkspaceICPProfile")
    existing = set(
        WorkspaceICPProfile.objects.values_list("workspace_id", flat=True)
    )
    batch = []
    for config in WorkspaceICPConfig.objects.all().iterator():
        if config.workspace_id in existing:
            continue
        size = dict(config.company_size_range or {})
        batch.append(
            WorkspaceICPProfile(
                workspace_id=config.workspace_id,
                is_default=True,
                name="Default ICP",
                industries=_dedupe(
                    [config.primary_industry, *(config.target_industry_verticals or [])]
                ),
                job_titles=_dedupe(config.target_job_titles),
                employees_min=size.get("min") if isinstance(size.get("min"), int) else None,
                employees_max=size.get("max") if isinstance(size.get("max"), int) else None,
            )
        )
    WorkspaceICPProfile.objects.bulk_create(batch, batch_size=500)


class Migration(migrations.Migration):

    dependencies = [
        ("workspaces", "0028_icp_profiles_company_profile_competitors"),
    ]

    operations = [
        migrations.RunPython(seed_default_profiles, migrations.RunPython.noop),
    ]
