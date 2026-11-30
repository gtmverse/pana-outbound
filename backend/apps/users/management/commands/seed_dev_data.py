"""
Temporary LOCAL/DEV ONLY — demo rows for clicking through the app (events, leads, expenses, etc.).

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

from decimal import Decimal
from datetime import date, time, timedelta

from django.core.management import call_command
from django.core.management.base import BaseCommand
from django.utils import timezone

from apps.categories.models import Category
from apps.events.models import Event
from apps.expenses.models import Budget, Expense, ExpenseCategory
from apps.expenses.models.expense import ExpenseStatus
from apps.leads.models import DemoBooking, Lead, LeadActivity, Person
from apps.roles.models import Role
from apps.tags.models import Tag
from apps.teams.models import Team, TeamMembership
from apps.types.models import EventType
from apps.users.models import User
from apps.workspaces.models import Workspace, WorkspaceMembership


def _today() -> date:
    return timezone.localdate()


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
    event: Event | None,
    source: str,
    defaults: dict,
    *,
    workspace=None,
) -> Lead:
    lead = Lead.objects.filter(person=person, event=event, source=source).first()
    if lead:
        for k, v in defaults.items():
            setattr(lead, k, v)
        if workspace is not None:
            lead.workspace = workspace
            lead.workspace_assignment_source = 'explicit'
        lead.save()
        return lead
    resolved_workspace = workspace or (event.workspace if event else None)
    return Lead.objects.create(
        person=person,
        event=event,
        source=source,
        workspace=resolved_workspace,
        workspace_assignment_source='explicit',
        **defaults,
    )


def _expense_upsert(workspace: Workspace, name: str, defaults: dict) -> Expense:
    exp = Expense.objects.filter(workspace=workspace, name=name).first()
    if exp:
        for k, v in defaults.items():
            setattr(exp, k, v)
        exp.save()
        return exp
    return Expense.objects.create(workspace=workspace, name=name, **defaults)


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
        cat_conf, _ = Category.objects.update_or_create(
            workspace=workspace,
            name="Conferences",
            defaults={
                "description": "Demo category",
                "color": "#3B82F6",
                "created_by": admin,
            },
        )
        EventType.objects.update_or_create(
            workspace=workspace,
            name="Trade Show",
            defaults={
                "description": "Demo event type",
                "category": cat_conf,
                "created_by": admin,
            },
        )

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
                "permissions": {"expenses": ["read"]},
            },
        )

        from apps.expenses.services.default_expense_categories import (
            ensure_default_expense_categories,
        )

        ensure_default_expense_categories(workspace)
        ec_travel = ExpenseCategory.objects.get(workspace=workspace, name="Travel")
        ec_food = ExpenseCategory.objects.get(workspace=workspace, name="Food & Beverage")
        ec_av = ExpenseCategory.objects.get(workspace=workspace, name="AV / Production")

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

        d0 = _today()
        launch_start = d0 + timedelta(days=14)
        mixer_start = d0 + timedelta(days=30)

        # --- Events ---
        ev_launch, _ = Event.objects.update_or_create(
            workspace=workspace,
            name="[dev-seed] Product Launch 2026",
            defaults={
                "owner": admin,
                "category": cat_conf,
                "description": "Flagship launch for QA.",
                "start_date": launch_start,
                "end_date": launch_start,
                "start_time": time(10, 0),
                "end_time": time(16, 0),
                "timezone": "America/New_York",
                "venue_name": "Convention Center Hall A",
                "city": "New York",
                "country": "USA",
                "status": Event.EventStatus.ACTIVE,
                "allocated_budget": Decimal("75000.00"),
                "expected_leads": 120,
                "expected_demo_bookings": 25,
                "expected_revenue": Decimal("250000.00"),
            },
        )
        ev_mixer, _ = Event.objects.update_or_create(
            workspace=workspace,
            name="[dev-seed] Partner Mixer",
            defaults={
                "owner": admin,
                "category": cat_conf,
                "description": "Evening networking event.",
                "start_date": mixer_start,
                "end_date": mixer_start,
                "start_time": time(18, 0),
                "end_time": time(21, 0),
                "timezone": "America/Los_Angeles",
                "venue_name": "Skyline Rooftop",
                "city": "San Francisco",
                "country": "USA",
                "status": Event.EventStatus.ACTIVE,
                "allocated_budget": Decimal("12000.00"),
                "expected_leads": 40,
                "expected_demo_bookings": 10,
                "expected_revenue": Decimal("50000.00"),
            },
        )
        past_day = d0 - timedelta(days=10)
        Event.objects.update_or_create(
            workspace=workspace,
            name="[dev-seed] Past Webinar (completed)",
            defaults={
                "owner": rep_user,
                "category": cat_conf,
                "description": "Completed event for testing the Completed tab.",
                "start_date": past_day,
                "end_date": past_day,
                "start_time": time(14, 0),
                "end_time": time(15, 0),
                "timezone": "UTC",
                "status": Event.EventStatus.COMPLETED,
                "allocated_budget": Decimal("5000.00"),
            },
        )

        Budget.objects.update_or_create(
            event=ev_launch,
            defaults={
                "workspace": workspace,
                "title": "Launch total budget",
                "total_budget": Decimal("50000.00"),
                "currency": workspace.currency,
                "category_allocations": {
                    str(ec_travel.id): 15000,
                    str(ec_food.id): 12000,
                    str(ec_av.id): 23000,
                },
                "notes": "Dev seed budget",
                "created_by": admin,
            },
        )
        Budget.objects.update_or_create(
            event=ev_mixer,
            defaults={
                "workspace": workspace,
                "title": "Mixer budget",
                "total_budget": Decimal("10000.00"),
                "currency": workspace.currency,
                "category_allocations": {
                    str(ec_food.id): 6000,
                    str(ec_av.id): 4000,
                },
                "created_by": admin,
            },
        )

        # --- Expenses ---
        _expense_upsert(
            workspace,
            "[dev-seed] Launch venue deposit",
            {
                "event": ev_launch,
                "amount": Decimal("15000.00"),
                "currency": workspace.currency,
                "category": ec_av,
                "status": ExpenseStatus.APPROVED,
                "spent_from": launch_start - timedelta(days=30),
                "description": "Signed contract deposit",
                "created_by": admin,
                "approved_by": admin,
                "approved_at": timezone.now() - timedelta(days=1),
            },
        )
        _expense_upsert(
            workspace,
            "[dev-seed] Mixer catering quote",
            {
                "event": ev_mixer,
                "amount": Decimal("4200.00"),
                "currency": workspace.currency,
                "category": ec_food,
                "status": ExpenseStatus.PENDING,
                "spent_from": mixer_start - timedelta(days=7),
                "description": "Awaiting approval",
                "created_by": rep_user,
            },
        )
        _expense_upsert(
            workspace,
            "[dev-seed] Team travel (no event)",
            {
                "event": None,
                "amount": Decimal("890.50"),
                "currency": workspace.currency,
                "category": ec_travel,
                "status": ExpenseStatus.APPROVED,
                "spent_from": d0 - timedelta(days=3),
                "description": "General workspace expense",
                "created_by": admin,
                "approved_by": admin,
                "approved_at": timezone.now() - timedelta(days=2),
            },
        )

        # --- Leads & people ---
        person_a = _person_upsert(
            "alex.johnson@acme.test",
            {
                "full_name": "Alex Johnson",
                "primary_phone": "+15551234567",
                "current_company": "Acme Corp",
                "current_title": "VP Engineering",
                "first_seen_event": ev_launch,
                "last_seen_event": ev_launch,
                "total_events_attended": 1,
            },
        )
        person_b = _person_upsert(
            "blake.lee@globex.test",
            {
                "full_name": "Blake Lee",
                "current_company": "Globex",
                "current_title": "Director of IT",
                "first_seen_event": ev_mixer,
                "last_seen_event": ev_mixer,
                "total_events_attended": 1,
            },
        )

        lead_a = _lead_upsert(
            person_a,
            ev_launch,
            "manual",
            {
                "first_name": "Alex",
                "last_name": "Johnson",
                "display_name": "Alex Johnson",
                "company": "Acme Corp",
                "job_title": "VP Engineering",
                "email": person_a.primary_email,
                "phone": person_a.primary_phone,
                "event_name": ev_launch.name,
                "event_date": ev_launch.start_date,
                "captured_by": admin,
                "assigned_to": rep_user,
                "status": "qualified",
                "lead_score": 72,
                "tags": ["VIP", "Enterprise"],
                "notes": "Interested in demo next week.",
                "event_interest_level": "hot",
            },
            workspace=workspace,
        )
        lead_b = _lead_upsert(
            person_b,
            ev_mixer,
            "qr",
            {
                "first_name": "Blake",
                "last_name": "Lee",
                "display_name": "Blake Lee",
                "company": "Globex",
                "email": person_b.primary_email,
                "event_name": ev_mixer.name,
                "event_date": ev_mixer.start_date,
                "captured_by": rep_user,
                "assigned_to": rep_user,
                "status": "qualified",
                "lead_score": 45,
                "notes": "Met at booth.",
                "event_interest_level": "warm",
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
                "event_name": ev_launch.name,
                "workspace_event": ev_launch,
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
                "event_name": ev_mixer.name,
                "workspace_event": ev_mixer,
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
                "workspace_event": ev_launch,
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
                f"  Tip: open the app at /events/{workspace.id}/… for workspace-scoped routes.\n"
                f"  If lists are still empty: log in as {admin.email}, or seed with\n"
                f"  --email <your-login> --into-existing-workspace so data lands in that workspace."
            )
        )
