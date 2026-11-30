
from __future__ import annotations

import logging
from dataclasses import dataclass

from apps.linkedin_campaigns.services.unipile_client import UnipileError

logger = logging.getLogger(__name__)


class ConnectionState:

    CONNECTED = 'connected'
    NOT_CONNECTED = 'not_connected'
    UNKNOWN = 'unknown'


class InviteState:

    NOT_SENT = 'not_sent'
    SENT_PENDING = 'sent_pending'
    ACCEPTED = 'accepted'
    UNKNOWN = 'unknown'


_TRANSIENT_STATUSES = {408, 425, 429, 500, 502, 503, 504}


def is_transient_provider_error(exc: Exception) -> bool:
    if isinstance(exc, UnipileError):
        return exc.status in _TRANSIENT_STATUSES
    return isinstance(exc, (TimeoutError, ConnectionError, OSError))


@dataclass(frozen=True)
class LeadLinkedInState:

    connection_state: str
    invite_state: str
    provider_id: str | None = None
    profile: dict | None = None
    error: str = ''

    @property
    def is_resolved(self) -> bool:
        return self.connection_state != ConnectionState.UNKNOWN

    @property
    def is_connected(self) -> bool:
        return self.connection_state == ConnectionState.CONNECTED

    def __str__(self) -> str:
        return f'connection={self.connection_state} invite={self.invite_state}'


def log_sequence_decision(lead, **fields) -> None:
    name = getattr(lead, 'display_name', None) or getattr(lead, 'email', None) or str(getattr(lead, 'id', lead))
    lines = ['[LINKEDIN SEQUENCE]', f'Lead: {name}']
    lines += [f'{label.replace("_", " ").title()}: {value}' for label, value in fields.items() if value not in (None, '')]
    logger.info('\n'.join(lines))


def invitation_sent_previously(enrollment) -> bool:
    from apps.linkedin_campaigns.models import (
        LinkedInSendLog,
        LinkedInSendLogStatus,
        LinkedInStepExecution,
        LinkedInStepExecutionStatus,
    )

    invite_actions = ['connection_request', 'invite']

    already = LinkedInStepExecution.objects.filter(
        enrollment=enrollment,
        step__action_type__in=invite_actions,
        status=LinkedInStepExecutionStatus.SUCCESS,
    ).exists()
    if already:
        return True

    return LinkedInSendLog.objects.filter(
        sequence_enrollment=enrollment,
        sequence_step__action_type__in=invite_actions,
        status=LinkedInSendLogStatus.SENT,
    ).exists()


def invite_state_from_profile(profile: dict) -> str | None:
    invitation = profile.get('invitation')
    if not isinstance(invitation, dict):
        return None

    inv_type = str(invitation.get('type') or '').upper().strip()
    inv_status = str(invitation.get('status') or '').upper().strip()

    if inv_type != 'SENT':
        return None
    if inv_status in ('PENDING', 'SENT'):
        return InviteState.SENT_PENDING
    if inv_status in ('ACCEPTED', 'CONNECTED'):
        return InviteState.ACCEPTED
    return None


def resolve_lead_linkedin_state(enrollment, connection, client=None) -> LeadLinkedInState:
    from apps.linkedin_campaigns.services.send_orchestrator import (
        extract_linkedin_slug,
        is_connected_from_profile,
    )
    from apps.linkedin_campaigns.services.unipile_client import Unipile

    lead = enrollment.lead

    if not connection or not connection.unipile_account_id or not lead.linkedin_url:
        return LeadLinkedInState(
            connection_state=ConnectionState.UNKNOWN,
            invite_state=InviteState.UNKNOWN,
            error='Missing sending account or lead LinkedIn URL',
        )

    if client is None:
        try:
            client = Unipile()
        except Exception as exc:
            return LeadLinkedInState(
                connection_state=ConnectionState.UNKNOWN,
                invite_state=InviteState.UNKNOWN,
                error=f'Provider client unavailable: {exc}'[:500],
            )

    try:
        profile = client.get_profile(
            connection.unipile_account_id, extract_linkedin_slug(lead.linkedin_url)
        )
    except Exception as exc:
        logger.warning(
            "Connection-state lookup failed for lead %s (%s) — treating as UNKNOWN, "
            "no branch will be taken: %s",
            lead.display_name or lead.id, 'transient' if is_transient_provider_error(exc) else 'permanent', exc,
        )
        return LeadLinkedInState(
            connection_state=ConnectionState.UNKNOWN,
            invite_state=InviteState.UNKNOWN,
            error=str(exc)[:500],
        )

    provider_id = profile.get('provider_id')
    connected = is_connected_from_profile(profile)

    if connected:
        invite_state = (
            InviteState.ACCEPTED
            if invitation_sent_previously(enrollment)
            else InviteState.NOT_SENT
        )
        return LeadLinkedInState(
            connection_state=ConnectionState.CONNECTED,
            invite_state=invite_state,
            provider_id=provider_id,
            profile=profile,
        )

    invite_state = invite_state_from_profile(profile)
    if invite_state is None:
        invite_state = (
            InviteState.SENT_PENDING
            if invitation_sent_previously(enrollment)
            else InviteState.NOT_SENT
        )

    return LeadLinkedInState(
        connection_state=ConnectionState.NOT_CONNECTED,
        invite_state=invite_state,
        provider_id=provider_id,
        profile=profile,
    )
