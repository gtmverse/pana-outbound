"""Lead status helpers: seeding, validation, defaults."""

from django.db import models, transaction
from django.db.models import Max

from common.cache_utils import get_or_set

from apps.leads.models.lead import Lead
from apps.leads.models.lead_status import LeadStatus

LEAD_COUNTS_CACHE_TTL = 30

DEFAULT_STATUSES = [
    {"name": "New", "slug": "new", "color": "#3B82F6", "order": 0, "is_default": True},
    {"name": "Qualified", "slug": "qualified", "color": "#10B981", "order": 1},
    {"name": "Contacted", "slug": "contacted", "color": "#F59E0B", "order": 2},
    {"name": "Converted", "slug": "converted", "color": "#8B5CF6", "order": 3},
    {"name": "Rejected", "slug": "rejected", "color": "#EF4444", "order": 4},
]


def _workspace_lead_filter(workspace_id):
    return models.Q(workspace_id=workspace_id)


def seed_workspace_lead_statuses(workspace_id, *, created_by=None):
    """Create default lead statuses for a workspace if none exist."""
    if LeadStatus.objects.filter(workspace_id=workspace_id).exists():
        return
    LeadStatus.objects.bulk_create(
        [
            LeadStatus(
                workspace_id=workspace_id,
                name=item["name"],
                slug=item["slug"],
                color=item["color"],
                order=item["order"],
                is_default=item.get("is_default", False),
                is_system=True,
                is_active=True,
                created_by=created_by,
            )
            for item in DEFAULT_STATUSES
        ]
    )


def ensure_workspace_lead_statuses(workspace_id):
    seed_workspace_lead_statuses(workspace_id)


def get_default_status_slug(workspace_id) -> str:
    ensure_workspace_lead_statuses(workspace_id)
    row = LeadStatus.objects.filter(
        workspace_id=workspace_id,
        is_default=True,
        is_active=True,
    ).first()
    if row:
        return row.slug
    row = (
        LeadStatus.objects.filter(workspace_id=workspace_id, is_active=True)
        .order_by("order")
        .first()
    )
    return row.slug if row else "new"


def validate_lead_status_slug(workspace_id, slug: str) -> str:
    """Return normalized slug if valid; raise ValueError if not."""
    if not slug:
        return get_default_status_slug(workspace_id)
    normalized = str(slug).strip().lower()
    ensure_workspace_lead_statuses(workspace_id)
    if LeadStatus.objects.filter(
        workspace_id=workspace_id,
        slug=normalized,
        is_active=True,
    ).exists():
        return normalized
    if Lead.objects.filter(status=normalized).filter(
        _workspace_lead_filter(workspace_id)
    ).exists():
        return normalized
    raise ValueError(
        f"Invalid lead status '{normalized}'. Configure statuses in Settings."
    )


def count_leads_with_status(workspace_id, slug: str) -> int:
    return Lead.objects.filter(workspace_id=workspace_id, status=slug).count()


def lead_counts_by_status(workspace_id) -> dict:
    """Single-query lead counts grouped by status slug."""
    cache_key = f"leads:counts_by_status:{workspace_id}"

    def _fetch():
        rows = (
            Lead.objects.filter(workspace_id=workspace_id)
            .values("status")
            .annotate(count=models.Count("id"))
        )
        return {row["status"]: row["count"] for row in rows}

    return get_or_set(cache_key, LEAD_COUNTS_CACHE_TTL, _fetch)


def invalidate_lead_counts_cache(workspace_id) -> None:
    from common.cache_utils import delete_cache

    delete_cache(f"leads:counts_by_status:{workspace_id}")


def next_order(workspace_id) -> int:
    current = LeadStatus.objects.filter(workspace_id=workspace_id).aggregate(
        m=Max("order")
    )["m"]
    return (current or 0) + 1


@transaction.atomic
def set_default_status(workspace_id, status_id):
    LeadStatus.objects.filter(workspace_id=workspace_id).update(is_default=False)
    LeadStatus.objects.filter(id=status_id, workspace_id=workspace_id).update(
        is_default=True
    )
