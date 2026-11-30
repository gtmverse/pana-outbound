from apps.leads.services.lead_scoring import (
    compute_icp_match_score,
    icp_match_status_from_score,
    scoring_context_from_signal,
)


def score_signal_icp_match(signal, workspace, event=None) -> tuple[int, dict]:
    """
    Returns (icp_score 0–100, breakdown dict).
    Uses event target ICP when set, merged with workspace ICP config.
    """
    ctx = scoring_context_from_signal(signal, workspace=workspace)
    return compute_icp_match_score(ctx, workspace=workspace, event=event)


def signal_icp_match_status(score: int | None) -> str:
    return icp_match_status_from_score(score)
