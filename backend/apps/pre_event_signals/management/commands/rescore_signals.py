from django.core.management.base import BaseCommand

from apps.pre_event_signals.models import SocialSignal
from apps.pre_event_signals.services.signal_processor import (
    get_effective_score_weights,
    score_signal,
)


class Command(BaseCommand):
    help = "Rescore existing social signals with time decay and current weight overrides"

    def add_arguments(self, parser):
        parser.add_argument("--event-id", type=str, default=None)
        parser.add_argument("--dry-run", action="store_true")

    def handle(self, *args, **options):
        qs = SocialSignal.objects.select_related("event", "person", "lead")
        if options["event_id"]:
            qs = qs.filter(event_id=options["event_id"])

        updated = 0
        for signal in qs.iterator(chunk_size=500):
            has_email = bool(
                (signal.person and signal.person.primary_email)
                or (signal.lead and signal.lead.email)
            )
            score, breakdown = score_signal(
                signal_type=signal.signal_type,
                engagement_count=signal.engagement_count,
                has_email=has_email,
                profile_completeness=0.5,
                signal_date=signal.signal_date,
                event_start_date=signal.event.start_date,
                score_weights=get_effective_score_weights(signal.workspace),
            )
            if not options["dry_run"]:
                signal.signal_score = score
                signal.score_breakdown = breakdown
                signal.save(update_fields=["signal_score", "score_breakdown"])
            updated += 1

        suffix = " (dry run)" if options["dry_run"] else ""
        self.stdout.write(self.style.SUCCESS(f"Rescored {updated} signals{suffix}"))
