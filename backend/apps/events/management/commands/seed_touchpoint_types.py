"""Ensure default touchpoint types exist (new + existing workspaces)."""

from django.core.management.base import BaseCommand

from apps.events.services.default_touchpoint_types import (
    ensure_default_touchpoint_types,
)
from apps.workspaces.models import Workspace


class Command(BaseCommand):
    help = "Ensure predefined touchpoint types exist for each workspace."

    def add_arguments(self, parser):
        parser.add_argument(
            "--workspace-id",
            type=str,
            help="Only process a single workspace",
        )

    def handle(self, *args, **options):
        workspace_id = options.get("workspace_id")
        qs = Workspace.objects.all().order_by("created_at")
        if workspace_id:
            qs = qs.filter(id=workspace_id)

        workspaces = list(qs)
        if not workspaces:
            self.stdout.write(self.style.WARNING("No workspaces found."))
            return

        for workspace in workspaces:
            rows = ensure_default_touchpoint_types(workspace)
            self.stdout.write(
                f"{workspace.name}: {len(rows)} touchpoint type(s) ensured"
            )

        self.stdout.write(
            self.style.SUCCESS(f"Done. Processed {len(workspaces)} workspace(s).")
        )
