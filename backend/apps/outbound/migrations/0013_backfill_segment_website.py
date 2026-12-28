"""Give segments built on your own audiences the website they were for.

Before, only audiences Atlas suggested from a website got one, so segments on
an audience you described or built showed under "Made by you". Fill it in only
where it's certain: the segment was made after the company profile was last
read, so the profile's website is the one it was selling.
"""

from django.db import migrations


def backfill(apps, schema_editor):
    Campaign = apps.get_model("outbound", "AutopilotCampaign")
    Profile = apps.get_model("outbound", "CompanyProfile")
    profiles = {
        p.workspace_id: p
        for p in Profile.objects.exclude(website_url="").exclude(analyzed_at=None)
    }
    for c in Campaign.objects.filter(source_website="", event_job=None).exclude(icp__source="event").select_related("icp"):
        p = profiles.get(c.workspace_id)
        if p and c.created_at >= p.analyzed_at:
            c.source_website = p.website_url[:500]
            c.save(update_fields=["source_website"])


class Migration(migrations.Migration):
    dependencies = [
        ("outbound", "0012_campaign_tone_manual_mode"),
    ]

    operations = [migrations.RunPython(backfill, migrations.RunPython.noop)]
