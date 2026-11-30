"""Print directory taxonomy labels that would be rewritten to canonical slugs.

This command never writes. Run it to review the backfill before applying it
by hand.
"""

from django.core.management.base import BaseCommand

from apps.platform.models.event_directory import EventDirectoryEntry
from apps.platform.services.directory_taxonomy import (
    TAXONOMY_FIELDS,
    normalize_taxonomy_value,
)


class Command(BaseCommand):
    help = (
        "Dry-run: print event-directory industry, format, audience, and price "
        "values that would change to canonical slugs. Does not update rows."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "--apply",
            action="store_true",
            help="Write the canonical slugs. Without this flag the command only prints.",
        )

    def handle(self, *args, **options):
        changes = 0
        rows = 0
        for entry in EventDirectoryEntry.objects.all().iterator():
            row_changes = []
            for field in TAXONOMY_FIELDS:
                current = getattr(entry, field) or ""
                normalized = normalize_taxonomy_value(current, field=field)
                if normalized != current:
                    row_changes.append((field, current, normalized))
            if not row_changes:
                continue
            rows += 1
            self.stdout.write(f"{entry.id}  {entry.name}")
            for field, current, normalized in row_changes:
                changes += 1
                self.stdout.write(f"  {field}: {current!r} -> {normalized!r}")
        if options.get("apply"):
            written = 0
            for entry in EventDirectoryEntry.objects.all().iterator():
                updates = {}
                for field in TAXONOMY_FIELDS:
                    current = getattr(entry, field) or ""
                    normalized = normalize_taxonomy_value(current, field=field)
                    if normalized != current:
                        updates[field] = normalized
                if updates:
                    EventDirectoryEntry.objects.filter(pk=entry.pk).update(**updates)
                    written += 1
            self.stdout.write(f"Updated {written} row(s).")
            return
        self.stdout.write(
            f"{changes} value(s) on {rows} row(s) would change. No rows were updated."
        )
