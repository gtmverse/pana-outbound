"""
Merge duplicate Person rows that share the same primary_email.

Usage:
  python manage.py merge_duplicate_persons --dry-run
  python manage.py merge_duplicate_persons --email user@example.com
  python manage.py merge_duplicate_persons
"""

from django.core.management.base import BaseCommand

from apps.leads.services.person_merge import merge_duplicate_persons


class Command(BaseCommand):
    help = "Merge duplicate Person records that share the same primary_email."

    def add_arguments(self, parser):
        parser.add_argument(
            "--email",
            help="Only merge duplicates for this email address.",
        )
        parser.add_argument(
            "--dry-run",
            action="store_true",
            help="Show what would be merged without changing data.",
        )

    def handle(self, *args, **options):
        dry_run = options["dry_run"]
        email = options.get("email")

        summary = merge_duplicate_persons(email=email, dry_run=dry_run)
        prefix = "Dry run — " if dry_run else ""

        if not summary["actions"]:
            self.stdout.write(self.style.SUCCESS(f"{prefix}No duplicate persons found."))
            return

        for action in summary["actions"]:
            self.stdout.write(
                f"  {'WOULD MERGE' if dry_run else 'MERGED'} "
                f"{action['merge_id']} -> {action['keep_id']} ({action['email']})"
            )

        self.stdout.write(
            self.style.SUCCESS(
                f"{prefix}Done — groups: {summary['groups']}, "
                f"people merged: {summary['merged_people']}"
            )
        )

        if not dry_run and summary["merged_people"]:
            self.stdout.write(
                "Next: run `python manage.py migrate leads` to apply the "
                "unique-email constraint migration if not already applied."
            )
