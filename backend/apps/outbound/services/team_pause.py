"""The workspace-wide "Pause team" switch.

Kept as its own flag rather than read off segment statuses: a team with no live
segment yet (setup still running, or waiting on a mailbox) can be paused too,
and nothing may take a segment live on its own while it is.
"""

from __future__ import annotations

from apps.outbound.models import CompanyProfile

TEAM_PAUSE_REASON = "Paused by you: whole team paused"
PAUSED_MESSAGE = "The team is paused. Resume it on the Live page first."


def is_paused(workspace_id) -> bool:
    return CompanyProfile.objects.filter(workspace_id=workspace_id, team_paused=True).exists()


def set_flag(workspace_id, paused: bool) -> None:
    profile, _ = CompanyProfile.objects.get_or_create(workspace_id=workspace_id)
    if profile.team_paused != paused:
        profile.team_paused = paused
        profile.save(update_fields=["team_paused", "updated_at"])


def hold(campaign) -> None:
    """Keep a segment that would have gone live paused until the team resumes."""
    from apps.outbound.models import AutopilotCampaign

    campaign.status = AutopilotCampaign.Status.PAUSED
    campaign.pause_reason = TEAM_PAUSE_REASON
    campaign.save(update_fields=["status", "pause_reason", "updated_at"])
