"""
Seed demo leads + tasks for the "My tasks" dashboard card.

Creates N leads assigned to a workspace member, each carrying one task in every
bucket the card renders (current / upcoming / overdue), so the tabs and the
5-per-page pagination have something realistic to show.

Everything it writes is tagged, so ``--clear`` takes it all back out again:
  * leads  -> ``raw_payload["demo_seed"] == "my-tasks-demo"``
  * tasks  -> description ends with ``[seed:my-tasks-demo]``

Usage:
  python manage.py seed_my_tasks_demo --email you@example.com
  python manage.py seed_my_tasks_demo --count 10 --workspace-id <uuid>
  python manage.py seed_my_tasks_demo --clear
"""

from datetime import timedelta

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from apps.leads.models.lead import Lead
from apps.leads.models.person import Person
from apps.tasks.models import Task
from apps.workspaces.models import WorkspaceMembership

User = get_user_model()

SEED_MARKER = "my-tasks-demo"
TASK_MARKER = f"[seed:{SEED_MARKER}]"

# (first, last, company, job title)
DEMO_PEOPLE = [
    ("Ananya", "Iyer", "Northwind Analytics", "VP Marketing"),
    ("Rahul", "Menon", "Belltower Logistics", "Head of Growth"),
    ("Priya", "Sharma", "Cobalt Health", "Director of Ops"),
    ("Daniel", "Okafor", "Vertex Robotics", "Product Lead"),
    ("Meera", "Krishnan", "Lumen Retail", "CMO"),
    ("Thomas", "Bergman", "Fairhaven Capital", "Partner"),
    ("Sneha", "Patel", "Arcadia Foods", "Category Manager"),
    ("Lucas", "Moreau", "Helio Energy", "Sustainability Lead"),
    ("Divya", "Nair", "Stonebridge Labs", "Research Director"),
    ("Kenji", "Watanabe", "Orion Mobility", "Regional Head"),
    ("Farah", "Haddad", "Meridian Media", "Brand Director"),
    ("Arjun", "Reddy", "Quartz Systems", "CTO"),
]

# (title, priority, status) per bucket — cycled so rows do not all look alike.
CURRENT_TASKS = [
    ("Call to confirm demo slot", "HIGH", "IN_PROGRESS"),
    ("Send pricing breakdown", "MEDIUM", "OPEN"),
    ("Share case study deck", "MEDIUM", "IN_PROGRESS"),
    ("Qualify budget and timeline", "HIGH", "OPEN"),
    ("Intro call with their ops team", "CRITICAL", "IN_PROGRESS"),
]

UPCOMING_TASKS = [
    ("Prepare onboarding walkthrough", "MEDIUM", "OPEN"),
    ("Schedule follow-up with decision maker", "HIGH", "OPEN"),
    ("Draft commercial proposal", "HIGH", "OPEN"),
    ("Send post-event recap", "LOW", "OPEN"),
    ("Book technical deep-dive", "MEDIUM", "OPEN"),
]

OVERDUE_TASKS = [
    ("Chase unanswered proposal", "CRITICAL", "OPEN"),
    ("Follow up on trial feedback", "HIGH", "OPEN"),
    ("Resend contract for signature", "CRITICAL", "IN_PROGRESS"),
    ("Collect security questionnaire", "MEDIUM", "OPEN"),
    ("Re-engage after no-show", "HIGH", "OPEN"),
]


class Command(BaseCommand):
    help = 'Seed demo leads and tasks for the "My tasks" dashboard card.'

    def add_arguments(self, parser):
        parser.add_argument(
            "--email",
            help="Workspace member the leads are assigned to. "
            "Defaults to the only active member when there is exactly one.",
        )
        parser.add_argument(
            "--workspace-id",
            help="Target workspace. Defaults to the only workspace the user belongs to.",
        )
        parser.add_argument(
            "--count",
            type=int,
            default=10,
            help="Tasks per bucket (default: 10). Also the number of leads created.",
        )
        parser.add_argument(
            "--clear",
            action="store_true",
            help="Delete previously seeded demo leads and tasks, then exit.",
        )

    # -- target resolution ------------------------------------------------
    def _resolve_user(self, email):
        if email:
            user = User.objects.filter(email__iexact=email).first()
            if not user:
                raise CommandError(f'No user with email "{email}".')
            return user

        memberships = WorkspaceMembership.objects.filter(
            is_active=True, user__isnull=False
        ).select_related("user")
        users = {m.user_id: m.user for m in memberships}
        if len(users) == 1:
            return next(iter(users.values()))
        raise CommandError(
            "Could not pick a user automatically — pass --email. "
            f"Active members found: {len(users)}."
        )

    def _resolve_workspace_id(self, user, workspace_id):
        memberships = WorkspaceMembership.objects.filter(user=user, is_active=True)
        if workspace_id:
            if not memberships.filter(workspace_id=workspace_id).exists():
                raise CommandError(
                    f"{user.email} is not an active member of workspace {workspace_id}."
                )
            return workspace_id

        ids = list(memberships.values_list("workspace_id", flat=True))
        if len(ids) == 1:
            return ids[0]
        raise CommandError(
            "Could not pick a workspace automatically — pass --workspace-id. "
            f"Memberships found: {len(ids)}."
        )

    # -- clear ------------------------------------------------------------
    def _clear(self, workspace_id):
        tasks = Task.objects.filter(
            workspace_id=workspace_id, description__endswith=TASK_MARKER
        )
        task_count = tasks.count()
        tasks.delete()

        leads = Lead.objects.filter(
            workspace_id=workspace_id, raw_payload__demo_seed=SEED_MARKER
        )
        person_ids = list(leads.values_list("person_id", flat=True))
        lead_count = leads.count()
        leads.delete()
        Person.objects.filter(id__in=person_ids, leads__isnull=True).delete()

        self.stdout.write(
            self.style.SUCCESS(
                f"Removed {task_count} seeded tasks and {lead_count} seeded leads."
            )
        )

    # -- seed -------------------------------------------------------------
    def _create_lead(self, workspace_id, user, index):
        first, last, company, title = DEMO_PEOPLE[index % len(DEMO_PEOPLE)]
        suffix = "" if index < len(DEMO_PEOPLE) else f"-{index // len(DEMO_PEOPLE)}"
        email = f"{first}.{last}{suffix}@{company.split()[0]}.example".lower()

        person = Person.objects.create(
            primary_email=email,
            full_name=f"{first} {last}",
            current_company=company,
            current_title=title,
        )
        return Lead.objects.create(
            workspace_id=workspace_id,
            person=person,
            source="manual",
            first_name=first,
            last_name=last,
            display_name=f"{first} {last}",
            company=company,
            job_title=title,
            email=email,
            assigned_to=user,
            captured_by=user,
            raw_payload={"demo_seed": SEED_MARKER},
        )

    def _create_task(self, lead, spec, due_date, user):
        title, priority, status = spec
        return Task.objects.create(
            workspace_id=lead.workspace_id,
            module_type="lead",
            module_id=lead.id,
            title=title,
            description=f"Demo data for the My tasks card. {TASK_MARKER}",
            status=status,
            priority=priority,
            due_date=due_date,
            assignee=user,
            created_by=user,
        )

    @transaction.atomic
    def handle(self, *args, **options):
        user = self._resolve_user(options.get("email"))
        workspace_id = self._resolve_workspace_id(user, options.get("workspace_id"))

        if options["clear"]:
            self._clear(workspace_id)
            return

        count = options["count"]
        if count < 1:
            raise CommandError("--count must be at least 1.")

        now = timezone.now()
        # Noon local keeps every task inside its intended day regardless of tz.
        noon = now.replace(hour=12, minute=0, second=0, microsecond=0)

        leads = [self._create_lead(workspace_id, user, i) for i in range(count)]

        created = {"current": 0, "upcoming": 0, "overdue": 0}
        for i, lead in enumerate(leads):
            # current: due today
            self._create_task(lead, CURRENT_TASKS[i % len(CURRENT_TASKS)], noon, user)
            created["current"] += 1

            # upcoming: 1..count days out
            self._create_task(
                lead,
                UPCOMING_TASKS[i % len(UPCOMING_TASKS)],
                noon + timedelta(days=i + 1),
                user,
            )
            created["upcoming"] += 1

            # overdue: 1..count days back (lands in the Pending tab, flagged red)
            self._create_task(
                lead,
                OVERDUE_TASKS[i % len(OVERDUE_TASKS)],
                noon - timedelta(days=i + 1),
                user,
            )
            created["overdue"] += 1

        self.stdout.write(
            self.style.SUCCESS(
                f"Seeded {len(leads)} leads assigned to {user.email} "
                f"in workspace {workspace_id}:"
            )
        )
        self.stdout.write(f'  current  : {created["current"]} tasks (due today)')
        self.stdout.write(f'  upcoming : {created["upcoming"]} tasks (due later)')
        self.stdout.write(
            f'  overdue  : {created["overdue"]} tasks (past due — shown under "Pending")'
        )
        self.stdout.write("")
        self.stdout.write("Undo with: python manage.py seed_my_tasks_demo --clear")
