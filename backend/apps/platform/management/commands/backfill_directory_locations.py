"""Backfill normalised country, region, and city from location text.

Dry-run by default. Pass --apply to write rows and refresh the search vector.
"""

from django.core.management.base import BaseCommand

from apps.platform.models.event_directory import EventDirectoryEntry
from apps.platform.services.directory_places import (
    apply_normalized_location,
    entry_location_text,
)
from apps.platform.services.directory_search import refresh_search_vectors


class Command(BaseCommand):
    help = "Backfill normalised directory locations from the existing location text."

    def add_arguments(self, parser):
        parser.add_argument(
            "--apply",
            action="store_true",
            help="Write normalised fields and refresh the search vector.",
        )

    def handle(self, *args, **options):
        apply = bool(options["apply"])
        changed = 0
        scanned = 0
        for entry in EventDirectoryEntry.objects.iterator():
            scanned += 1
            before = (
                entry.normalized_country,
                entry.normalized_region,
                entry.normalized_city,
            )
            apply_normalized_location(entry)
            after = (
                entry.normalized_country,
                entry.normalized_region,
                entry.normalized_city,
            )
            if before == after:
                continue
            changed += 1
            self.stdout.write(
                f"{entry.id} {entry.name}: "
                f"country {before[0]!r} -> {after[0]!r}, "
                f"region {before[1]!r} -> {after[1]!r}, "
                f"city {before[2]!r} -> {after[2]!r} "
                f"({entry_location_text(entry)})"
            )
            if apply:
                EventDirectoryEntry.objects.filter(pk=entry.pk).update(
                    normalized_country=after[0],
                    normalized_region=after[1],
                    normalized_city=after[2],
                )
        if apply:
            refreshed = refresh_search_vectors()
            self.stdout.write(
                self.style.SUCCESS(
                    f"Updated {changed} of {scanned} row(s). "
                    f"Refreshed {refreshed} search vector(s)."
                )
            )
            return
        self.stdout.write(
            f"{changed} of {scanned} row(s) would change. "
            "No rows were updated. Re-run with --apply to write."
        )
