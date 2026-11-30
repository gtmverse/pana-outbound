import logging
from datetime import datetime
from math import exp

from django.utils import dateparse, timezone

from apps.leads.services.person_identity import resolve_person_by_linkedin_url
from apps.pre_event_signals.services.apify_payloads import (
    handle_from_linkedin_profile_url,
)
from apps.pre_event_signals.services.post_text import normalize_post_text
from apps.pre_event_signals.services.signal_intelligence import (
    SIGNAL_TYPE_PRIORITY,
    analyze_signal_intelligence,
    author_kind_from_profile_url,
    build_post_entry,
    merge_posts,
    pick_primary_signal_type,
    posts_from_intelligence,
)
from apps.pre_event_signals.models import PreEventSignalConfig, SocialSignal

logger = logging.getLogger(__name__)

# Base points per signal type. profile_mention has no scoring weight and falls
# back to the default of 20; it only ranks when picking a primary type.
SCORE_WEIGHTS = {
    k: v for k, v in SIGNAL_TYPE_PRIORITY.items() if k != "profile_mention"
}


def get_effective_score_weights(workspace=None) -> dict:
    weights = dict(SCORE_WEIGHTS)
    if workspace is None:
        return weights
    from apps.workspaces.models import WorkspaceICPConfig

    try:
        icp = WorkspaceICPConfig.objects.get(workspace=workspace)
    except WorkspaceICPConfig.DoesNotExist:
        return weights
    for key, value in (icp.signal_weight_overrides or {}).items():
        if key in weights:
            weights[key] = int(value)
    return weights


def _normalize_date(value):
    if value is None:
        return None
    if hasattr(value, "date"):
        return value.date()
    return value


def time_decay_multiplier(signal_date, event_start_date) -> float:
    """
    Returns a multiplier between 0.3 and 1.0.
    Signals within 14 days of event → 1.0
    Signals 60+ days before event   → ~0.3
    Decay is exponential.
    """
    if not signal_date or not event_start_date:
        return 0.7

    signal_date = _normalize_date(signal_date)
    event_start_date = _normalize_date(event_start_date)

    days_before = (event_start_date - signal_date).days

    if days_before <= 0:
        return 1.0
    if days_before <= 14:
        return 1.0
    if days_before >= 180:
        return 0.3

    decay = exp(-0.007 * (days_before - 14))
    return round(max(0.3, min(1.0, decay)), 3)


def _parse_signal_date(raw_value) -> datetime:
    if raw_value is None:
        return timezone.now()
    if isinstance(raw_value, datetime):
        dt = raw_value
    else:
        dt = dateparse.parse_datetime(str(raw_value))
        if dt is None:
            parsed_date = dateparse.parse_date(str(raw_value))
            if parsed_date:
                dt = datetime.combine(parsed_date, datetime.min.time())
    if dt is None:
        return timezone.now()
    if timezone.is_naive(dt):
        return timezone.make_aware(dt, timezone.get_current_timezone())
    return dt


def _profile_completeness(raw: dict) -> float:
    fields = ["name", "fullName", "headline", "profileUrl", "email", "company"]
    filled = sum(1 for field in fields if raw.get(field))
    return filled / len(fields)


def score_signal(
    signal_type: str,
    engagement_count: int,
    has_email: bool,
    profile_completeness: float,
    signal_date=None,
    event_start_date=None,
    score_weights: dict | None = None,
    *,
    post_count: int = 1,
) -> tuple[int, dict]:
    weights = score_weights or SCORE_WEIGHTS
    base = weights.get(signal_type, 20)
    engagement = min(engagement_count / 10, 20)
    email_bonus = 15 if has_email else 0
    profile_bonus = profile_completeness * 10
    multi_post_bonus = min(10, max(0, post_count - 1) * 3)

    raw_score = base + engagement + email_bonus + profile_bonus + multi_post_bonus

    decay = time_decay_multiplier(signal_date, event_start_date)
    final = min(int(raw_score * decay), 100)

    norm_signal_date = _normalize_date(signal_date)
    norm_event_date = _normalize_date(event_start_date)

    breakdown = {
        "base": base,
        "engagement": round(engagement, 1),
        "email_bonus": email_bonus,
        "profile_bonus": round(profile_bonus, 1),
        "multi_post_bonus": multi_post_bonus,
        "raw_score": round(raw_score, 1),
        "decay_multiplier": decay,
        "days_before_event": (
            (norm_event_date - norm_signal_date).days
            if norm_signal_date and norm_event_date
            else None
        ),
        "final_score": final,
        "type": signal_type,
    }
    return final, breakdown


def _extract_handle(raw: dict) -> str | None:
    for key in ("handle", "username", "publicIdentifier", "authorUsername", "userName"):
        value = raw.get(key)
        if value:
            return str(value).strip().lstrip("@")
    author = raw.get("author")
    if isinstance(author, dict):
        for key in ("username", "publicIdentifier", "handle", "userName"):
            value = author.get(key)
            if value:
                return str(value).strip().lstrip("@")
    profile_url = (
        raw.get("profileUrl")
        or raw.get("profile")
        or (author.get("profileUrl") if isinstance(author, dict) else None)
        or (author.get("profile_url") if isinstance(author, dict) else None)
        or ""
    )
    if profile_url:
        handle = handle_from_linkedin_profile_url(profile_url)
        if handle:
            return handle
    return None


def _profile_url_from_raw(raw: dict) -> str:
    author = raw.get("author") if isinstance(raw.get("author"), dict) else {}
    reactor = raw.get("reactor") if isinstance(raw.get("reactor"), dict) else {}
    return (
        raw.get("profileUrl")
        or raw.get("profile")
        or author.get("profileUrl")
        or author.get("profile_url")
        or reactor.get("profile_url")
        or reactor.get("profileUrl")
        or ""
    )


def _try_match_person(signal: SocialSignal, workspace) -> None:
    """Match signal to Person via Person.linkedin_url (people only)."""
    if signal.author_kind == SocialSignal.AuthorKind.COMPANY:
        return
    if not signal.social_profile_url:
        return
    person = resolve_person_by_linkedin_url(
        signal.social_profile_url,
        workspace=workspace,
    )
    if person:
        signal.person = person
        signal.save(update_fields=["person_id"])


def signal_has_full_profile(signal: SocialSignal) -> bool:
    """True once company data is known: Apollo enrichment finished or a lead is linked."""
    status = (signal.enrichment_data or {}).get("status")
    return status == "completed" or bool(signal.lead_id)


def apply_icp_scoring(signal: SocialSignal, workspace, event) -> None:
    from apps.pre_event_signals.services.icp_filter import score_signal_icp_match

    icp_score, icp_breakdown = score_signal_icp_match(signal, workspace, event=event)
    # Before enrichment most company criteria are unknown and score 0, which
    # buried good people. Use the estimate until the full profile is in.
    estimated = icp_breakdown.get("estimated")
    unknown = (icp_breakdown.get("coverage") or {}).get("unknown")
    if not signal_has_full_profile(signal) and estimated is not None and unknown:
        icp_score = estimated
        icp_breakdown["score_basis"] = "estimate"
    else:
        icp_breakdown["score_basis"] = "full"

    previous_breakdown = signal.icp_score_breakdown or {}
    signal.icp_score = icp_score
    signal.icp_score_breakdown = icp_breakdown
    signal.icp_match_status = (
        "strong"
        if icp_score >= 70
        else "partial"
        if icp_score >= 40
        else "weak"
    )
    update_fields = ["icp_score", "icp_score_breakdown", "icp_match_status"]

    config = PreEventSignalConfig.objects.filter(event=event).first()
    threshold = config.auto_dismiss_below_icp if config else None
    if threshold is not None and signal.author_kind != SocialSignal.AuthorKind.COMPANY:
        # Only signals nobody has reviewed yet are dismissed automatically, and
        # only those are restored when a rescore lifts them over the threshold.
        if icp_score < threshold and signal.review_status == SocialSignal.ReviewStatus.PENDING:
            signal.review_status = SocialSignal.ReviewStatus.DISMISSED
            icp_breakdown["auto_dismissed"] = True
            update_fields.append("review_status")
        elif (
            icp_score >= threshold
            and signal.review_status == SocialSignal.ReviewStatus.DISMISSED
            and previous_breakdown.get("auto_dismissed")
        ):
            signal.review_status = SocialSignal.ReviewStatus.PENDING
            update_fields.append("review_status")
        elif signal.review_status == SocialSignal.ReviewStatus.DISMISSED and previous_breakdown.get(
            "auto_dismissed"
        ):
            icp_breakdown["auto_dismissed"] = True

    signal.save(update_fields=update_fields)


def rescore_signal(signal: SocialSignal, workspace=None, event=None) -> SocialSignal:
    """Recompute ICP fit and attend likelihood, e.g. after the event's ICP changed."""
    event = event or signal.event
    workspace = workspace or signal.workspace
    apply_icp_scoring(signal, workspace, event)
    signal.intelligence_data = analyze_signal_intelligence(signal, event=event)
    signal.save(update_fields=["intelligence_data"])
    return signal


def rescore_event_signals(event) -> int:
    """Rescore every person and company signal on an event. Returns the count."""
    count = 0
    qs = SocialSignal.objects.filter(event=event).select_related("lead", "workspace")
    for signal in qs.iterator(chunk_size=200):
        rescore_signal(signal, signal.workspace, event)
        count += 1
    return count


def _refresh_signal_from_posts(
    signal: SocialSignal,
    event,
    workspace,
    raw: dict,
    score_weights: dict,
) -> SocialSignal:
    posts = posts_from_intelligence(signal.intelligence_data)
    total_engagement = sum(int(p.get("engagement_count") or 0) for p in posts)
    signal_types = [p.get("signal_type") or signal.signal_type for p in posts]
    primary_type = pick_primary_signal_type(signal_types)

    latest = posts[0] if posts else {}
    signal.signal_type = primary_type
    signal.post_url = latest.get("post_url") or signal.post_url
    signal.post_content = latest.get("post_content") or signal.post_content
    if latest.get("signal_date"):
        signal.signal_date = _parse_signal_date(latest.get("signal_date"))
    signal.engagement_count = total_engagement

    score, breakdown = score_signal(
        signal_type=primary_type,
        engagement_count=total_engagement,
        has_email=bool(raw.get("email")),
        profile_completeness=_profile_completeness(raw),
        signal_date=signal.signal_date,
        event_start_date=event.start_date,
        score_weights=score_weights,
        post_count=len(posts),
    )
    signal.signal_score = score
    signal.score_breakdown = breakdown
    signal.intelligence_data = analyze_signal_intelligence(signal, event=event)
    signal.save(
        update_fields=[
            "signal_type",
            "post_url",
            "post_content",
            "signal_date",
            "engagement_count",
            "signal_score",
            "score_breakdown",
            "intelligence_data",
        ]
    )
    apply_icp_scoring(signal, workspace, event)
    signal.intelligence_data = analyze_signal_intelligence(signal, event=event)
    signal.save(update_fields=["intelligence_data"])
    return signal


def process_raw_signal(
    raw: dict,
    event,
    workspace,
    signal_type: str,
    platform: str,
) -> SocialSignal | None:
    handle = _extract_handle(raw)
    if not handle:
        return None

    profile_url = _profile_url_from_raw(raw)
    author_kind = author_kind_from_profile_url(profile_url)

    post_url = (
        raw.get("_source_post_url")
        or raw.get("postUrl")
        or raw.get("url")
        or raw.get("tweetUrl")
        or ""
    )
    post_content = normalize_post_text(
        raw.get("text") or raw.get("content") or raw.get("commentary")
    )
    engagement_count = int(
        raw.get("likesCount")
        or raw.get("likeCount")
        or raw.get("numLikes")
        or raw.get("reactionsCount")
        or 0
    )
    signal_date = _parse_signal_date(raw.get("postedAt") or raw.get("createdAt"))
    score_weights = get_effective_score_weights(workspace)

    post_entry = build_post_entry(
        post_url=post_url,
        post_content=post_content,
        signal_date=signal_date,
        engagement_count=engagement_count,
        signal_type=signal_type,
    )

    existing = SocialSignal.objects.filter(
        event=event,
        platform=platform,
        social_handle=handle,
    ).first()

    if existing:
        posts = merge_posts(posts_from_intelligence(existing.intelligence_data), post_entry)
        existing.intelligence_data = {
            **(existing.intelligence_data or {}),
            "posts": posts,
        }
        if profile_url and not existing.social_profile_url:
            existing.social_profile_url = profile_url
        if not existing.social_name:
            author = raw.get("author") if isinstance(raw.get("author"), dict) else {}
            existing.social_name = (
                raw.get("name")
                or raw.get("fullName")
                or author.get("name")
                or author.get("fullName")
                or ""
            )
        existing.author_kind = author_kind
        _refresh_signal_from_posts(existing, event, workspace, raw, score_weights)
        if not existing.person_id:
            _try_match_person(existing, workspace)
        return existing

    author = raw.get("author") if isinstance(raw.get("author"), dict) else {}
    score, breakdown = score_signal(
        signal_type=signal_type,
        engagement_count=engagement_count,
        has_email=bool(raw.get("email")),
        profile_completeness=_profile_completeness(raw),
        signal_date=signal_date,
        event_start_date=event.start_date,
        score_weights=score_weights,
        post_count=1,
    )

    signal = SocialSignal.objects.create(
        event=event,
        workspace=workspace,
        platform=platform,
        signal_type=signal_type,
        author_kind=author_kind,
        social_handle=handle,
        social_name=(
            raw.get("name")
            or raw.get("fullName")
            or author.get("name")
            or author.get("fullName")
            or ""
        ),
        social_profile_url=profile_url,
        social_headline=(
            raw.get("headline")
            or raw.get("description")
            or author.get("headline")
            or ""
        ),
        avatar_url=raw.get("avatarUrl") or author.get("avatarUrl") or "",
        post_url=post_url,
        post_content=post_content,
        signal_date=signal_date,
        engagement_count=engagement_count,
        signal_score=score,
        score_breakdown=breakdown,
        intelligence_data={"posts": [post_entry], "post_count": 1},
    )

    signal.intelligence_data = analyze_signal_intelligence(signal, event=event)
    signal.save(update_fields=["intelligence_data"])
    _try_match_person(signal, workspace)
    apply_icp_scoring(signal, workspace, event)
    signal.intelligence_data = analyze_signal_intelligence(signal, event=event)
    signal.save(update_fields=["intelligence_data"])
    return signal
