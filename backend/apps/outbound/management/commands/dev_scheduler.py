"""Local stand-in for Celery beat: runs the outbound loop every few seconds.

    python manage.py dev_scheduler                 # every 20s
    python manage.py dev_scheduler --fast-follow-ups   # don't wait days between sequence steps

Local development only (refuses to run with DEBUG off).
"""

from __future__ import annotations

import time

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone


class Command(BaseCommand):
    help = "Run autopilot ticks, due sequence sends and out-of-office resumes in a loop (local dev)."

    def add_arguments(self, parser):
        parser.add_argument("--interval", type=int, default=20, help="Seconds between ticks.")
        parser.add_argument(
            "--fast-follow-ups",
            action="store_true",
            help="Make every waiting sequence step due immediately, so follow-ups arrive in minutes.",
        )
        parser.add_argument("--once", action="store_true", help="Run a single tick and exit.")

    def handle(self, *args, **opts):
        if not settings.DEBUG:
            raise CommandError("dev_scheduler is for local development only (DEBUG is off).")
        from apps.email_campaigns.models import EnrollmentStatus, SequenceEnrollment
        from apps.email_campaigns.tasks import process_due_sequence_enrollments
        from apps.outbound.reply_tasks import resume_out_of_office
        from apps.outbound.tasks import run_active_autopilot_campaigns

        from apps.outbound.services import agent_runs

        # The live agents view counts down to the next tick using this interval.
        agent_runs.SCHEDULER_INTERVAL_OVERRIDE = max(1, opts["interval"])
        self.stdout.write(f"dev_scheduler: ticking every {opts['interval']}s (Ctrl+C to stop)")
        while True:
            started = timezone.now()
            if opts["fast_follow_ups"]:
                moved = SequenceEnrollment.objects.filter(
                    status=EnrollmentStatus.ACTIVE, next_send_at__gt=started
                ).update(next_send_at=started)
                if moved:
                    self.stdout.write(f"  fast-follow-ups: {moved} step(s) made due now")
            for label, fn in (
                ("autopilot", run_active_autopilot_campaigns),
                ("sequence sends", process_due_sequence_enrollments),
                ("out-of-office resumes", resume_out_of_office),
            ):
                try:
                    result = fn()
                    if result:
                        self.stdout.write(f"  {label}: {result}")
                except Exception as exc:  # keep the loop alive; show what failed
                    self.stderr.write(f"  {label} failed: {exc!r}")
            if opts["once"]:
                return
            time.sleep(max(1, opts["interval"]))
