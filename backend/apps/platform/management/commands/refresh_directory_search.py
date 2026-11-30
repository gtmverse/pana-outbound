"""Rebuild directory full-text vectors. No-op on databases other than Postgres."""

from django.core.management.base import BaseCommand

from apps.platform.services.directory_search import refresh_search_vectors


class Command(BaseCommand):
    help = "Fill search_vector for event directory rows."

    def handle(self, *args, **options):
        updated = refresh_search_vectors()
        self.stdout.write(f"Refreshed {updated} directory search vectors.")
