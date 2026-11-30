"""Celery tasks backing the Insights CSV export."""

from __future__ import annotations

import base64
import csv

from common.csv_safety import SafeCsvWriter
import io
import logging
from datetime import date, datetime, time, timedelta

import resend
from celery import shared_task
from django.conf import settings
from django.db.models import Count
from django.utils import timezone

from apps.leads.models import Lead
from apps.leads.services.lead_list_queryset import workspace_leads_queryset
from apps.users.models import (
    BusinessCardContactDownload,
    BusinessCardLinkTap,
    BusinessCardScan,
    BusinessCardView,
    User,
)
from apps.workspaces.models import Workspace, WorkspaceMembership

logger = logging.getLogger(__name__)


def _parse_date(value, fallback):
    if not value:
        return fallback
    try:
        return datetime.strptime(str(value)[:10], "%Y-%m-%d").date()
    except (ValueError, TypeError):
        return fallback


def _range_window(start: date, end: date):
    tz = timezone.get_current_timezone()
    start_dt = datetime.combine(start, time.min).replace(tzinfo=tz)
    end_dt = (datetime.combine(end, time.min) + timedelta(days=1)).replace(tzinfo=tz)
    return start_dt, end_dt


def _card_owner_filter(workspace_id: str, team_id: str, member_id: str) -> dict:
    kwargs = {
        "business_card__workspace_id": workspace_id,
        "business_card__user__isnull": False,
    }
    if member_id and member_id != "all":
        kwargs["business_card__user_id"] = member_id
    if team_id and team_id != "all":
        kwargs["business_card__user__team_memberships__team_id"] = team_id
    return kwargs


def _build_csv(workspace_id: str, filters: dict) -> str:
    """Build a single CSV containing KPI + per-member rows."""
    start = _parse_date(filters.get("start"), date.today() - timedelta(days=29))
    end = _parse_date(filters.get("end"), date.today())
    if start > end:
        start, end = end, start
    start_dt, end_dt = _range_window(start, end)
    event_id = filters.get("event_id") or "all"
    team_id = filters.get("team_id") or "all"
    member_id = filters.get("member_id") or "all"

    leads_qs = workspace_leads_queryset(workspace_id).filter(
        captured_at__gte=start_dt,
        captured_at__lt=end_dt,
    )
    if event_id != "all":
        leads_qs = leads_qs.filter(event_id=event_id)
    if team_id != "all":
        leads_qs = leads_qs.filter(team_id=team_id)
    if member_id != "all":
        leads_qs = leads_qs.filter(captured_by_id=member_id)

    from apps.leads.services.lead_list_queryset import exclude_crm_imported_leads

    leads_qs = exclude_crm_imported_leads(leads_qs)

    owner_kwargs = _card_owner_filter(workspace_id, team_id, member_id)
    scans_qs = BusinessCardScan.objects.filter(
        scanned_at__gte=start_dt, scanned_at__lt=end_dt, **owner_kwargs
    ).distinct()
    views_qs = BusinessCardView.objects.filter(
        viewed_at__gte=start_dt, viewed_at__lt=end_dt, **owner_kwargs
    ).distinct()
    downloads_qs = BusinessCardContactDownload.objects.filter(
        downloaded_at__gte=start_dt, downloaded_at__lt=end_dt, **owner_kwargs
    ).distinct()
    taps_qs = BusinessCardLinkTap.objects.filter(
        tapped_at__gte=start_dt, tapped_at__lt=end_dt, **owner_kwargs
    ).distinct()

    def _by_user(qs, field):
        return {
            row[field]: row["c"]
            for row in qs.values(field).annotate(c=Count("id"))
        }

    leads_by = _by_user(
        leads_qs.exclude(captured_by__isnull=True), "captured_by"
    )
    views_by = _by_user(views_qs, "business_card__user")
    scans_by = _by_user(scans_qs, "business_card__user")
    downloads_by = _by_user(downloads_qs, "business_card__user")
    taps_by = _by_user(taps_qs, "business_card__user")

    buf = io.StringIO()
    # Wrapped so a value beginning with = + - @ is written as text.
    # Those come from public form submissions and would otherwise run
    # as a formula when somebody opens the file (CSV injection).
    writer = SafeCsvWriter(csv.writer(buf))
    writer.writerow(
        [f"Insights export for workspace {workspace_id}"]
    )
    writer.writerow([f"Period: {start} to {end}"])
    writer.writerow(
        [
            f"Filters — event: {event_id}, team: {team_id}, member: {member_id}"
        ]
    )
    writer.writerow([])
    writer.writerow(["Metric", "Value"])
    writer.writerow(["Leads captured", leads_qs.count()])
    writer.writerow(["Card views", views_qs.count()])
    writer.writerow(["Card scans", scans_qs.count()])
    writer.writerow(["Contact downloads", downloads_qs.count()])
    writer.writerow(["Link taps", taps_qs.count()])
    writer.writerow([])
    writer.writerow(
        [
            "Member name",
            "Email",
            "Role",
            "Leads",
            "Views",
            "Scans",
            "Contact downloads",
            "Link taps",
            "Total",
            "Last seen",
        ]
    )

    memberships = WorkspaceMembership.objects.filter(
        workspace_id=workspace_id, is_active=True
    ).select_related("user")
    if team_id != "all":
        memberships = memberships.filter(
            user__team_memberships__team_id=team_id
        )
    if member_id != "all":
        memberships = memberships.filter(user_id=member_id)

    for m in memberships:
        u = m.user
        if not u:
            continue
        name = (u.name or "").strip() or (u.email or "").split("@")[0]
        leads_count = int(leads_by.get(u.id, 0) or 0)
        views_count = int(views_by.get(u.id, 0) or 0)
        scans_count = int(scans_by.get(u.id, 0) or 0)
        downloads_count = int(downloads_by.get(u.id, 0) or 0)
        taps_count = int(taps_by.get(u.id, 0) or 0)
        total = (
            leads_count + views_count + scans_count + downloads_count + taps_count
        )
        last_seen = u.last_login.isoformat() if u.last_login else ""
        writer.writerow(
            [
                name,
                u.email or "",
                m.role,
                leads_count,
                views_count,
                scans_count,
                downloads_count,
                taps_count,
                total,
                last_seen,
            ]
        )

    return buf.getvalue()


@shared_task(
    bind=True,
    max_retries=2,
    default_retry_delay=15,
    autoretry_for=(Exception,),
    retry_backoff=True,
)
def export_insights_csv_task(self, workspace_id: str, user_id: str, filters: dict):
    """Build the Insights CSV and email it to `user_id` via Resend."""
    try:
        workspace = Workspace.objects.filter(id=workspace_id).first()
        user = User.objects.filter(id=user_id).first()
        if not workspace or not user or not user.email:
            logger.warning(
                "export_insights_csv_task: missing workspace/user/email (ws=%s, u=%s)",
                workspace_id,
                user_id,
            )
            return

        csv_text = _build_csv(workspace_id, filters or {})
        csv_b64 = base64.b64encode(csv_text.encode("utf-8")).decode("ascii")
        today_label = date.today().isoformat()
        filename = f"insights-{workspace.name.replace(' ', '_')}-{today_label}.csv"[:150]

        resend.api_key = getattr(settings, "RESEND_API_KEY", None)
        if not resend.api_key:
            logger.warning(
                "export_insights_csv_task: RESEND_API_KEY not set; skipping email"
            )
            return

        from common.platform_email import send_platform_email

        rendered = send_platform_email(
            'insights_export',
            user.email,
            {
                'workspace_name': workspace.name,
                'start_date': str(filters.get('start') or ''),
                'end_date': str(filters.get('end') or ''),
            },
            attachments=[
                {
                    'filename': filename,
                    'content': csv_b64,
                }
            ],
        )
        if rendered.get('error'):
            logger.error('export_insights_csv_task: send failed: %s', rendered['error'])
    except Exception:
        logger.exception("export_insights_csv_task failed")
        raise
