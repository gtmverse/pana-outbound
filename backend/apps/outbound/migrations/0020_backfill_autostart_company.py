"""Give the newest run of the workspace's current website a copy of the
company profile, so its project keeps that company after another site runs."""

from urllib.parse import urlparse

from django.db import migrations

FIELDS = (
    "company_name", "summary", "offering", "value_props", "proof_points",
    "target_customers", "competitors", "tone", "website_url", "logo_url",
)


def _host(url):
    raw = (url or "").strip()
    if not raw:
        return ""
    host = urlparse(raw if "://" in raw else f"https://{raw}").hostname or raw
    return host.lower().removeprefix("www.")


def backfill(apps, schema_editor):
    CompanyProfile = apps.get_model("outbound", "CompanyProfile")
    AutostartJob = apps.get_model("outbound", "AutostartJob")
    for profile in CompanyProfile.objects.exclude(website_url=""):
        site = _host(profile.website_url)
        jobs = AutostartJob.objects.filter(workspace_id=profile.workspace_id, company={}).exclude(website_url="").order_by("-started_at")
        job = next((j for j in jobs if _host(j.website_url) == site), None)
        if job:
            job.company = {k: getattr(profile, k) for k in FIELDS}
            job.save(update_fields=["company"])


class Migration(migrations.Migration):
    dependencies = [("outbound", "0019_autostart_company")]
    operations = [migrations.RunPython(backfill, migrations.RunPython.noop)]
