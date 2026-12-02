"""
Temporary LOCAL/DEV ONLY — demo rows for clicking through the app (leads, demos, tags, teams, etc.).

Do not run in production. Safe to delete later; data is tagged (e.g. [dev-seed], slug dev-seed-workspace).

Important: ``migrate`` only creates tables — it does not insert rows. You must run this command to get demo data.

The UI loads lists for ``/users/me`` → ``active_workspace`` (your newest active membership). If you seed the
default ``demo@example.com`` workspace but log in as another user, screens will look empty. Either:

  - Log in as that demo user, or
  - Run with ``--email <your-login-email>`` and ``--into-existing-workspace`` so samples are created in the
    workspace you already see after signup.

Usage (from backend/):
  python manage.py seed_dev_data
  python manage.py seed_dev_data --email you@example.com --into-existing-workspace --reset-password
  python manage.py seed_dev_data --email demo@example.com --password devseed123 --reset-password
"""

from __future__ import annotations

from datetime import timedelta

from django.core.management import call_command
from django.core.management.base import BaseCommand
from django.utils import timezone

from apps.leads.models import DemoBooking, Lead, LeadActivity, Person
from apps.roles.models import Role
from apps.tags.models import Tag
from apps.teams.models import Team, TeamMembership
from apps.users.models import User
from apps.workspaces.models import Workspace, WorkspaceMembership


def _person_upsert(primary_email: str, defaults: dict) -> Person:
    p = Person.objects.filter(primary_email=primary_email).first()
    if p:
        for k, v in defaults.items():
            setattr(p, k, v)
        p.save()
        return p
    return Person.objects.create(primary_email=primary_email, **defaults)


def _lead_upsert(
    person: Person,
    source: str,
    defaults: dict,
    *,
    workspace,
) -> Lead:
    lead = Lead.objects.filter(person=person, workspace=workspace, source=source).first()
    if lead:
        for k, v in defaults.items():
            setattr(lead, k, v)
        lead.workspace_assignment_source = 'explicit'
        lead.save()
        return lead
    return Lead.objects.create(
        person=person,
        source=source,
        workspace=workspace,
        workspace_assignment_source='explicit',
        **defaults,
    )


def _demo_upsert_manual(workspace: Workspace, lead_email: str, defaults: dict) -> DemoBooking:
    db = (
        DemoBooking.objects.filter(
            workspace=workspace,
            source="manual",
            lead_email=lead_email,
        )
        .order_by("created_at")
        .first()
    )
    if db:
        for k, v in defaults.items():
            setattr(db, k, v)
        db.save()
        return db
    return DemoBooking.objects.create(
        workspace=workspace,
        lead_email=lead_email,
        source="manual",
        **defaults,
    )


class Command(BaseCommand):
    help = (
        "TEMPORARY: insert demo rows for local QA (migrate alone leaves the DB empty). "
        "Not for production. Use --into-existing-workspace with your login email if the UI shows no data."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "--into-existing-workspace",
            action="store_true",
            help=(
                "Create sample rows in the workspace this user already belongs to "
                "(newest active membership), instead of a separate dev-seed workspace. "
                "Use with --email set to the account you log into the app with."
            ),
        )
        parser.add_argument(
            "--email",
            default="demo@example.com",
            help="Primary demo user email (workspace admin).",
        )
        parser.add_argument(
            "--password",
            default="devseed123",
            help="Password set when user is created or when --reset-password is used.",
        )
        parser.add_argument(
            "--reset-password",
            action="store_true",
            help="Update the primary user's password to --password.",
        )
        parser.add_argument(
            "--workspace-slug",
            default="dev-seed-workspace",
            help="Slug for the demo workspace.",
        )
        parser.add_argument(
            "--skip-email-templates",
            action="store_true",
            help="Do not run seed_email_templates for the workspace.",
        )
        parser.add_argument(
            "--secondary-email",
            default="rep@example.com",
            help="Second workspace member (sales rep) for assignments.",
        )

    def handle(self, *args, **options):
        email = options["email"].strip().lower()
        password = options["password"]
        reset_pw = options["reset_password"]
        slug = options["workspace_slug"].strip()
        skip_templates = options["skip_email_templates"]
        rep_email = options["secondary_email"].strip().lower()
        into_existing = options["into_existing_workspace"]

        admin, created = User.objects.get_or_create(
            email=email,
            defaults={
                "name": "Demo Admin",
                "is_signup_completed": True,
                "is_email_verified": True,
            },
        )
        if created or reset_pw:
            admin.set_password(password)
            admin.save()

        rep_user, rep_created = User.objects.get_or_create(
            email=rep_email,
            defaults={
                "name": "Demo Sales Rep",
                "is_signup_completed": True,
                "is_email_verified": True,
            },
        )
        if rep_created or reset_pw:
            rep_user.set_password(password)
            rep_user.save()

        workspace = None
        if into_existing:
            m = (
                WorkspaceMembership.objects.filter(user=admin, is_active=True)
                .select_related("workspace")
                .order_by("-created_at")
                .first()
            )
            if m:
                workspace = m.workspace
                self.stdout.write(
                    self.style.NOTICE(
                        f"Seeding into existing workspace: {workspace.name} (id={workspace.id})"
                    )
                )

        if workspace is None:
            workspace, _ = Workspace.objects.update_or_create(
                slug=slug,
                defaults={
                    "name": "Dev Seed Workspace",
                    "owner": admin,
                    "domain": "dev-seed.example.com",
                    "currency": "USD",
                },
            )

        WorkspaceMembership.objects.update_or_create(
            workspace=workspace,
            user=admin,
            defaults={
                "role": "admin",
                "is_active": True,
                "invited_by": None,
                "invite_token": None,
                "invited_email": None,
            },
        )
        WorkspaceMembership.objects.update_or_create(
            workspace=workspace,
            user=rep_user,
            defaults={
                "role": "sales_rep",
                "is_active": True,
                "invited_by": admin,
                "invite_token": None,
                "invited_email": None,
            },
        )

        # --- Taxonomy ---
        Tag.objects.update_or_create(
            workspace=workspace,
            title="VIP",
            defaults={
                "description": "High-priority",
                "color": "#CA8A04",
                "created_by": admin,
            },
        )
        Tag.objects.update_or_create(
            workspace=workspace,
            title="Enterprise",
            defaults={
                "description": "Enterprise segment",
                "color": "#7C3AED",
                "created_by": admin,
            },
        )

        Role.objects.update_or_create(
            workspace=workspace,
            name="Reviewer",
            defaults={
                "description": "Sample custom role",
                "created_by": admin,
                "permissions": {"lead": {"read": True, "create": False, "edit": False, "delete": False}},
            },
        )

        team, _ = Team.objects.update_or_create(
            workspace=workspace,
            name="Field Sales",
            defaults={
                "description": "Demo team",
                "created_by": admin,
            },
        )
        TeamMembership.objects.update_or_create(
            team=team,
            user=admin,
            defaults={"role": "lead", "is_active": True},
        )
        TeamMembership.objects.update_or_create(
            team=team,
            user=rep_user,
            defaults={"role": "member", "is_active": True},
        )

        # --- Leads & people ---
        person_a = _person_upsert(
            "alex.johnson@acme.test",
            {
                "full_name": "Alex Johnson",
                "primary_phone": "+15551234567",
                "current_company": "Acme Corp",
                "current_title": "VP Engineering",
            },
        )
        person_b = _person_upsert(
            "blake.lee@globex.test",
            {
                "full_name": "Blake Lee",
                "current_company": "Globex",
                "current_title": "Director of IT",
            },
        )

        lead_a = _lead_upsert(
            person_a,
            "manual",
            {
                "first_name": "Alex",
                "last_name": "Johnson",
                "display_name": "Alex Johnson",
                "company": "Acme Corp",
                "job_title": "VP Engineering",
                "email": person_a.primary_email,
                "phone": person_a.primary_phone,
                "captured_by": admin,
                "assigned_to": rep_user,
                "status": "qualified",
                "lead_score": 72,
                "tags": ["VIP", "Enterprise"],
                "notes": "Interested in demo next week.",
            },
            workspace=workspace,
        )
        lead_b = _lead_upsert(
            person_b,
            "csv",
            {
                "first_name": "Blake",
                "last_name": "Lee",
                "display_name": "Blake Lee",
                "company": "Globex",
                "email": person_b.primary_email,
                "captured_by": rep_user,
                "assigned_to": rep_user,
                "status": "qualified",
                "lead_score": 45,
                "notes": "Imported from CSV list.",
            },
            workspace=workspace,
        )

        if not LeadActivity.objects.filter(lead=lead_a, action="seed_note").exists():
            LeadActivity.objects.create(
                lead=lead_a,
                user=admin,
                action="seed_note",
                details="Created by seed_dev_data",
            )

        now = timezone.now()
        _demo_upsert_manual(
            workspace,
            "alex.johnson@acme.test",
            {
                "lead": lead_a,
                "person": person_a,
                "rep": rep_user,
                "created_by": admin,
                "lead_name": "Alex Johnson",
                "company": "Acme Corp",
                "event_name": "Discovery call",
                "start_time": now + timedelta(days=3, hours=2),
                "end_time": now + timedelta(days=3, hours=3),
                "timezone": "America/New_York",
                "meeting_link": "https://meet.example.com/seed-demo-1",
                "status": "scheduled",
                "mode": "virtual",
                "notes": "Seed demo booking (manual)",
            },
        )
        DemoBooking.objects.update_or_create(
            workspace=workspace,
            calendly_event_uri="https://api.calendly.com/scheduled_events/seed-dev-001",
            defaults={
                "lead_name": "Calendly Guest",
                "lead_email": "guest.calendly@example.test",
                "company": "Calendly Test Co",
                "event_name": "Intro call",
                "start_time": now + timedelta(days=7),
                "end_time": now + timedelta(days=7, hours=1),
                "timezone": "UTC",
                "status": "scheduled",
                "source": "calendly",
                "mode": "virtual",
                "calendly_meeting_url": "https://calendly.com/events/seed",
            },
        )
        DemoBooking.objects.update_or_create(
            workspace=workspace,
            hubspot_meeting_id="seed-hubspot-meeting-001",
            defaults={
                "lead_name": "HubSpot Prospect",
                "lead_email": "prospect.hubspot@example.test",
                "company": "Inbound Inc",
                "event_name": "HubSpot sync demo",
                "start_time": now + timedelta(days=5),
                "end_time": now + timedelta(days=5, hours=1),
                "timezone": "UTC",
                "status": "scheduled",
                "source": "hubspot",
                "mode": "virtual",
                "raw_hubspot_meeting_data": {
                    "id": "seed-hubspot-meeting-001",
                    "title": "Seed CRM meeting",
                },
            },
        )

        if not skip_templates:
            call_command("seed_email_templates", workspace=str(workspace.id))

        self.stdout.write(
            self.style.SUCCESS(
                f"Dev seed complete.\n"
                f"  Workspace: {workspace.name} (slug={workspace.slug}, id={workspace.id})\n"
                f"  Admin login: {admin.email}  (password: set on create or via --reset-password)\n"
                f"  Rep login:   {rep_user.email}\n"
                f"  Tip: open the app at /w/{workspace.id}/… for workspace-scoped routes.\n"
                f"  If lists are still empty: log in as {admin.email}, or seed with\n"
                f"  --email <your-login> --into-existing-workspace so data lands in that workspace."
            )
        )
