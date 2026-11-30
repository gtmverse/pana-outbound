"""Aggregate metrics for form analytics API."""

from __future__ import annotations

from datetime import timedelta

from django.db.models import Count
from django.db.models.functions import TruncDate
from django.utils import timezone

from apps.forms.models import Form

SPARKLINE_DAYS = 14


def _count_between(qs, start_date, end_date):
    return qs.filter(
        submitted_at__date__gte=start_date,
        submitted_at__date__lte=end_date,
    ).count()


def _sparkline_series(qs, *, days: int = SPARKLINE_DAYS) -> list[dict]:
    today = timezone.localdate()
    start = today - timedelta(days=days - 1)
    rows = (
        qs.filter(submitted_at__date__gte=start)
        .annotate(date=TruncDate('submitted_at'))
        .values('date')
        .annotate(count=Count('id'))
    )
    by_date = {row['date']: row['count'] for row in rows}
    return [
        {
            'date': (start + timedelta(days=i)).isoformat(),
            'count': by_date.get(start + timedelta(days=i), 0),
        }
        for i in range(days)
    ]


def _timeline_all_time(qs) -> list[dict]:
    rows = (
        qs.annotate(date=TruncDate('submitted_at'))
        .values('date')
        .annotate(count=Count('id'))
        .order_by('date')
    )
    return [
        {'date': row['date'].isoformat() if row['date'] else None, 'count': row['count']}
        for row in rows
    ]


def build_form_analytics_payload(form: Form) -> dict:
    clean_qs = form.submissions.filter(is_spam=False)
    spam_qs = form.submissions.filter(is_spam=True)

    total_submissions = clean_qs.count()
    spam_count = spam_qs.count()
    conversion_rate = (
        round(total_submissions / form.view_count * 100, 1)
        if form.view_count > 0
        else 0
    )

    today = timezone.localdate()
    last_7_start = today - timedelta(days=6)
    prev_7_start = today - timedelta(days=13)
    prev_7_end = today - timedelta(days=7)
    last_30_start = today - timedelta(days=29)

    return {
        'view_count': form.view_count,
        'submission_count': total_submissions,
        'spam_count': spam_count,
        'conversion_rate': conversion_rate,
        'timeline': _timeline_all_time(clean_qs),
        'spam_timeline': _timeline_all_time(spam_qs),
        'sparkline_submissions': _sparkline_series(clean_qs),
        'sparkline_spam': _sparkline_series(spam_qs),
        'summary': {
            'submissions_last_7d': _count_between(clean_qs, last_7_start, today),
            'submissions_prev_7d': _count_between(clean_qs, prev_7_start, prev_7_end),
            'submissions_last_30d': _count_between(clean_qs, last_30_start, today),
            'spam_last_7d': _count_between(spam_qs, last_7_start, today),
            'spam_prev_7d': _count_between(spam_qs, prev_7_start, prev_7_end),
        },
    }
