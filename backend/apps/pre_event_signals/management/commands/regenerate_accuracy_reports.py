from django.core.management.base import BaseCommand
from django.db import transaction

from apps.events.models import Event
from apps.pre_event_signals.models import SignalAccuracyReport
from apps.pre_event_signals.services.accuracy_service import generate_accuracy_report


class Command(BaseCommand):
    help = (
        "Rebuild existing signal accuracy reports against attendance evidence. "
        "Reports for events with no attendance data are removed."
    )

    def add_arguments(self, parser):
        parser.add_argument("--event-id", type=str, default=None)
        parser.add_argument("--dry-run", action="store_true")

    def handle(self, *args, **options):
        event_ids = SignalAccuracyReport.objects.values_list("event_id", flat=True)
        if options["event_id"]:
            event_ids = event_ids.filter(event_id=options["event_id"])
        events = Event.objects.filter(id__in=list(event_ids)).select_related("workspace")

        regenerated = removed = 0
        for event in events:
            old = SignalAccuracyReport.objects.get(event=event)
            with transaction.atomic():
                report = generate_accuracy_report(event, event.workspace)
                if report is None:
                    removed += 1
                    new_pct = "removed"
                else:
                    regenerated += 1
                    new_pct = f"{report.overall_accuracy_pct}%"
                self.stdout.write(
                    f"{event.id} {event.name}: {old.overall_accuracy_pct}% -> {new_pct}"
                )
                if options["dry_run"]:
                    transaction.set_rollback(True)

        suffix = " (dry run, nothing saved)" if options["dry_run"] else ""
        self.stdout.write(
            self.style.SUCCESS(
                f"Regenerated {regenerated} reports, removed {removed}{suffix}"
            )
        )
