from __future__ import annotations

from django.core.management.base import BaseCommand, CommandError

from apps.platform.services.directory_embeddings import (
    backfill_published_embeddings,
    embeddings_enabled,
)


class Command(BaseCommand):
    help = (
        "Embed published event-directory rows (manual + imported) into pgvector. "
        "Uses the current DATABASE_URL; run locally first, then again on staging."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "--dry-run",
            action="store_true",
            help="Count rows that would be embedded without calling OpenAI.",
        )
        parser.add_argument(
            "--force",
            action="store_true",
            help="Re-embed all published rows, even if the hash is unchanged.",
        )
        parser.add_argument("--limit", type=int, default=None)
        parser.add_argument("--batch-size", type=int, default=100)

    def handle(self, *args, **options):
        dry_run = bool(options["dry_run"])
        if not dry_run and not embeddings_enabled():
            raise CommandError("OPENAI_API_KEY is not configured")

        self.stdout.write("Scanning published event-directory rows…")
        stats = backfill_published_embeddings(
            force=bool(options["force"]),
            limit=options["limit"],
            batch_size=options["batch_size"] or 100,
            dry_run=dry_run,
        )
        suffix = " (dry run)" if dry_run else ""
        self.stdout.write(
            self.style.SUCCESS(
                "Directory embeddings"
                f"{suffix}: scanned={stats['scanned']} embedded={stats['embedded']} "
                f"unchanged={stats['unchanged']} cleared={stats['cleared']} "
                f"skipped={stats['skipped']} errors={stats['errors']}"
            )
        )
        if dry_run:
            self.stdout.write(
                "Re-run without --dry-run to embed published rows into pgvector."
            )
            return
        if stats["errors"] and not stats["embedded"]:
            raise CommandError(
                "No published rows were embedded. Check OPENAI_API_KEY and retry."
            )
