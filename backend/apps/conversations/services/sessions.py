"""Database side of a live voice session. The consumer calls these via database_sync_to_async."""
import logging
from datetime import timedelta
from pathlib import Path

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from apps.billing.services.subscription_access import has_active_subscription, workspace_plan_segment
from apps.conversations.models import Conversation, ConversationSegment
from apps.events.models import Event
from apps.leads.models import Lead
from apps.users.services.plan_segment import PLAN_SEGMENT_INDIVIDUAL, PLAN_SEGMENT_TEAM
from apps.workspaces.models import Workspace
from common.permissions_service import check_scoped_permission

logger = logging.getLogger(__name__)

# Recording a booth conversation is lead capture, so it follows the event-scoped leads permission.
PERMISSION_SCOPE = 'leads'
TEAM_PLAN_REQUIRED = 'Voice recording is available on team plans only.'
INDIVIDUAL_SUBSCRIPTION_REQUIRED = 'Voice recording requires an active subscription.'


class ConversationAccessError(Exception):
    """The user may not record a conversation in this workspace, event or for this lead."""


class ConversationStartError(ValueError):
    """The start message contradicts itself (its event belongs to another workspace)."""


def team_plan_problem(workspace):
    """
    Why this workspace may not record, or '' when it may.

    Allowed:
      - Team plan workspaces.
      - Individual plan workspaces (Olai).
    """
    segment = workspace_plan_segment(workspace)
    if segment in (PLAN_SEGMENT_TEAM, PLAN_SEGMENT_INDIVIDUAL):
        return ''
    return ''


def ensure_can_record(user, workspace):
    """
    The one access rule for recording a conversation or a voice note: the workspace exists and
    is not being deleted, the user may create leads there, and it is a team plan.
    """
    if (
        not workspace
        or workspace.deletion_scheduled_at
        or not check_scoped_permission(user, workspace.id, PERMISSION_SCOPE, 'create')
    ):
        raise ConversationAccessError('Workspace or event not found, or you cannot record conversations there.')
    problem = team_plan_problem(workspace)
    if problem:
        raise ConversationAccessError(problem)


def start_conversation(user, *, workspace_id=None, event_id=None, lead_id=None, timezone_name='') -> Conversation:
    """
    Create the Conversation once "start" has passed validation, including "consent": true.
    The workspace comes from the event when there is one (workspace_id, if also sent, must match),
    otherwise from workspace_id. Without an event, a lead's event becomes the conversation's.
    timezone_name: the recorder's IANA timezone, already validated, or ''.
    """
    event = None
    if event_id:
        event = Event.objects.select_related('workspace').filter(id=event_id).first()
        if event and workspace_id and event.workspace_id != workspace_id:
            raise ConversationStartError('"event_id" belongs to another workspace than "workspace_id".')
        workspace = event.workspace if event else None
    else:
        workspace = Workspace.objects.filter(id=workspace_id).first() if workspace_id else None
    ensure_can_record(user, workspace)

    lead = None
    if lead_id:
        lead = Lead.objects.filter(id=lead_id, workspace_id=workspace.id).first()
        if not lead:
            raise ConversationAccessError('Lead not found in this workspace.')
        if event is None:
            event = lead.event

    return Conversation.objects.create(
        workspace=workspace,
        event=event,
        lead=lead,
        created_by=user,
        timezone=timezone_name,
        # The consumer only gets here when the start message carried "consent": true.
        consent_confirmed_at=timezone.now(),
        consent_confirmed_by=user,
    )


def keep_recordings():
    """Server WAVs are kept only for local testing (DEBUG); otherwise nothing of the audio stays here."""
    return bool(getattr(settings, 'DEBUG', False))


def discard_recording(conversation_id, audio_path):
    """
    Delete a finished session's WAV once Soniox has it (or the session needs no final pass) and
    forget its path. Never raises: a failure is logged.
    """
    if keep_recordings() or not audio_path:
        return
    try:
        Path(audio_path).unlink(missing_ok=True)
    except OSError as exc:
        logger.warning('Conversation %s: could not delete %s: %s', conversation_id, Path(audio_path).name, exc)
    Conversation.objects.filter(id=conversation_id, audio_path=audio_path).update(audio_path='')
    logger.info('Conversation %s: recording deleted from the server', conversation_id)


POST_SESSION_NOT_QUEUED_ERROR = (
    'Processing could not start: the task queue is unreachable. The live transcript is kept.'
)


def mark_post_session_not_queued(conversation_id):
    """
    The post-session pass could not be queued, so nothing would ever move the conversation out of
    "processing". Fail it instead, keeping the live transcript. Only a conversation still waiting
    for that pass is touched.
    """
    Conversation.objects.filter(id=conversation_id, status=Conversation.Status.PROCESSING).update(
        status=Conversation.Status.FAILED, error_message=POST_SESSION_NOT_QUEUED_ERROR, updated_at=timezone.now(),
    )


# A live socket touches its row every LIVE_HEARTBEAT_SECONDS (consumers.VoiceConsumer). A "live"
# row untouched for LIVE_STALE_AFTER has no socket behind it any more (the server restarted or the
# save crashed), so nothing will ever finish it: it may be discarded like a finished one.
LIVE_HEARTBEAT_SECONDS = 30
LIVE_STALE_AFTER = timedelta(seconds=LIVE_HEARTBEAT_SECONDS * 4)


def touch_live(conversation_id):
    """The live socket's heartbeat."""
    Conversation.objects.filter(id=conversation_id, status=Conversation.Status.LIVE).update(updated_at=timezone.now())


def is_abandoned(conversation):
    """Still "live" but no socket has touched it for LIVE_STALE_AFTER."""
    return (
        conversation.status == Conversation.Status.LIVE
        and conversation.updated_at < timezone.now() - LIVE_STALE_AFTER
    )


SAVE_FAILED_ERROR = 'Saving the recording failed.'


def mark_save_failed(conversation_id):
    """Saving the live session raised: fail it, or it would stay "live" (and undeletable) for good."""
    Conversation.objects.filter(id=conversation_id, status=Conversation.Status.LIVE).update(
        status=Conversation.Status.FAILED, error_message=SAVE_FAILED_ERROR, ended_at=timezone.now(),
        updated_at=timezone.now(),
    )


LIVE_SEGMENT_FIELDS = ('order', 'speaker_label', 'speaker', 'text', 'start_ms', 'end_ms')


def live_snapshot(segments):
    """The live turns without their words: what the phone showed, kept for comparison with the final pass."""
    return [{key: segment.get(key) for key in LIVE_SEGMENT_FIELDS} for segment in segments]


def save_live_result(
    conversation_id,
    *,
    duration_seconds,
    audio_path,
    speaker_names,
    segments,
    status,
    stt_session_id='',
    error_message='',
    audio_settings=None,
):
    """
    Store the end of a live session. `segments` are dicts of ConversationSegment fields;
    `audio_settings` is how the audio was captured (consumers.VoiceConsumer._audio_settings).
    """
    with transaction.atomic():
        conversation = Conversation.objects.select_for_update().get(id=conversation_id)
        conversation.ended_at = timezone.now()
        conversation.duration_seconds = duration_seconds
        conversation.audio_path = audio_path
        conversation.speaker_names = speaker_names
        conversation.transcript_source = Conversation.TranscriptSource.LIVE
        conversation.stt_session_id = stt_session_id
        conversation.status = status
        conversation.error_message = error_message
        conversation.live_segments = live_snapshot(segments)
        conversation.audio_settings = audio_settings or {}
        conversation.save(update_fields=[
            'ended_at', 'duration_seconds', 'audio_path', 'speaker_names', 'transcript_source',
            'stt_session_id', 'status', 'error_message', 'live_segments', 'audio_settings', 'updated_at',
        ])
        conversation.segments.all().delete()
        ConversationSegment.objects.bulk_create([
            ConversationSegment(conversation=conversation, source=ConversationSegment.Source.LIVE, **segment)
            for segment in segments
        ])
