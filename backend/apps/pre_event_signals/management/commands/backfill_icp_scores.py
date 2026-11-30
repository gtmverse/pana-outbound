from django.core.management.base import BaseCommand

from apps.pre_event_signals.models import SocialSignal
from apps.pre_event_signals.services.icp_filter import score_signal_icp_match


class Command(BaseCommand):
    help = "Backfill ICP scores for social signals missing icp_score"

    def add_arguments(self, parser):
        parser.add_argument("--event-id", type=str, default=None)
        parser.add_argument("--dry-run", action="store_true")

    def handle(self, *args, **options):
        qs = SocialSignal.objects.filter(icp_score__isnull=True).select_related(
            "event__workspace", "person", "lead"
        )
        if options["event_id"]:
            qs = qs.filter(event_id=options["event_id"])

        updated = 0
        for signal in qs.iterator(chunk_size=200):
            score, breakdown = score_signal_icp_match(
                signal,
                signal.workspace,
                event=signal.event,
            )
            signal.icp_score = score
            signal.icp_score_breakdown = breakdown
            signal.icp_match_status = (
                "strong"
                if score >= 70
                else "partial"
                if score >= 40
                else "weak"
            )
            if not options["dry_run"]:
                signal.save(
                    update_fields=[
                        "icp_score",
                        "icp_score_breakdown",
                        "icp_match_status",
                    ]
                )
            updated += 1

        suffix = " (dry run)" if options["dry_run"] else ""
        self.stdout.write(self.style.SUCCESS(f"Backfilled ICP for {updated} signals{suffix}"))
