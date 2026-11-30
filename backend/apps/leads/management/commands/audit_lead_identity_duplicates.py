"""
Report leads that share a name + Company identity in a workspace.

The name is the Display Name, else First + Last Name.

Read-only. Leads created while email was the duplicate key can share an
identity — usually the same person under two emails. Nothing here merges them; review the
report and merge by hand where it is the same person.

Usage:
  python manage.py audit_lead_identity_duplicates
  python manage.py audit_lead_identity_duplicates --workspace <uuid>
  python manage.py audit_lead_identity_duplicates --summary
"""

from collections import defaultdict

from django.core.management.base import BaseCommand

from apps.leads.models import Lead
from apps.leads.services.lead_dedup import lead_identity_key, lead_identity_name


class Command(BaseCommand):
    help = "Report (never merge) leads sharing name + Company in a workspace."

    def add_arguments(self, parser):
        parser.add_argument("--workspace", help="Only this workspace id.")
        parser.add_argument(
            "--summary",
            action="store_true",
            help="Counts only, without listing each lead.",
        )

    def handle(self, *args, **options):
        qs = Lead.objects.all()
        if options.get("workspace"):
            qs = qs.filter(workspace_id=options["workspace"])

        groups: dict[tuple[str, str], list[dict]] = defaultdict(list)
        keyless = 0
        rows = qs.values(
            "id", "workspace_id", "display_name", "first_name", "last_name", "company",
            "email", "event_id", "source", "captured_at",
        ).order_by("captured_at").iterator(chunk_size=2000)
        for row in rows:
            name = lead_identity_name(row["display_name"], row["first_name"], row["last_name"])
            key = lead_identity_key(name, row["company"])
            if not key:
                keyless += 1
                continue
            groups[(str(row["workspace_id"]), key)].append(row)

        shared = {k: v for k, v in groups.items() if len(v) > 1}
        for (workspace_id, key), leads in sorted(shared.items()):
            self.stdout.write(f"{workspace_id}  {key}  ({len(leads)} leads)")
            if options["summary"]:
                continue
            for lead in leads:
                self.stdout.write(
                    f"    {lead['id']}  {lead['first_name']} {lead['last_name']}"
                    f"  <{lead['email'] or '-'}>  source={lead['source']}"
                    f"  event={lead['event_id'] or '-'}"
                )

        self.stdout.write(
            self.style.SUCCESS(
                f"Identities shared by more than one lead: {len(shared)} "
                f"({sum(len(v) for v in shared.values())} leads). "
                f"Leads without a name + Company: {keyless}."
            )
        )
