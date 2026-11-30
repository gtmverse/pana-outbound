"""Score leads that were created without a score.

Leads from forms, imports, CRM syncs and ticket purchases used to be saved
without a lead score, so they never counted as hot. New leads are now scored
on create; this command catches up the existing ones.

    python manage.py backfill_lead_scores               # all workspaces
    python manage.py backfill_lead_scores --workspace <uuid>
    python manage.py backfill_lead_scores --dry-run
"""

from django.core.management.base import BaseCommand

from apps.leads.models import Lead
from apps.leads.services.lead_scoring import recompute_and_persist_lead_scores


class Command(BaseCommand):
    help = "Compute scores for leads that have none."

    def add_arguments(self, parser):
        parser.add_argument("--workspace", help="Only this workspace id.")
        parser.add_argument("--limit", type=int, default=0, help="Stop after this many leads (0 = no limit).")
        parser.add_argument("--dry-run", action="store_true", help="Count only; change nothing.")

    def handle(self, *args, workspace=None, limit=0, dry_run=False, **options):
        qs = Lead.objects.filter(lead_score__isnull=True, ai_lead_score__isnull=True).order_by("created_at")
        if workspace:
            qs = qs.filter(workspace_id=workspace)
        total = qs.count()
        if limit:
            total = min(total, limit)
        self.stdout.write(f"{total} unscored leads{' (dry run)' if dry_run else ''}.")
        if dry_run or not total:
            return

        done = failed = 0
        ids = list(qs.values_list("id", flat=True)[: limit or None])
        for start in range(0, len(ids), 200):
            batch = Lead.objects.filter(id__in=ids[start : start + 200]).select_related("workspace", "event")
            for lead in batch:
                try:
                    recompute_and_persist_lead_scores(lead, workspace=lead.workspace, event=lead.event)
                    done += 1
                except Exception as exc:  # keep going; report at the end
                    failed += 1
                    self.stderr.write(f"Lead {lead.id}: {exc}")
            self.stdout.write(f"  {done + failed}/{total}")
        self.stdout.write(self.style.SUCCESS(f"Scored {done} leads. {failed} failed."))
