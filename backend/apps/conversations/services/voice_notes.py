"""
Quick voice notes: a staff member's short note about a lead. The phone records offline and uploads
the file once (POST /v1/<workspace_id>/voice-notes/upload/); this process hands it straight to the
speech-to-text service (Soniox) and keeps nothing - no S3, no file on disk once the request ends. The usual
pass (tasks.reprocess_conversation) then transcribes it without speaker labels, analyses it, updates
the lead and deletes Soniox's copy. Contract: docs/ai-notetaker.md (A3).

Idempotent on client_uuid. A note is "accepted" once Soniox has the job (its transcript id is
stored); from then on every retry returns that note and nothing is sent again. Until then one request
at a time may hold the note ("claim": awaiting_upload -> processing); a claim older than
CLAIM_STALE_AFTER without a job (the request died) can be taken over.
"""
import io
import logging
import struct
import threading
import uuid
import wave
from datetime import timedelta

from django.conf import settings
from django.db import IntegrityError, close_old_connections, transaction
from django.db.models import Q
from django.utils import timezone

from apps.conversations.models import Conversation
from apps.conversations.services import stt
from apps.conversations.services.stt_context import context_for

logger = logging.getLogger(__name__)

MAX_BYTES = 5 * 1024 * 1024
MAX_DURATION_SECONDS = 120
DURATION_SLACK_SECONDS = 1  # encoders pad a note stopped at exactly 120 s by a few milliseconds
FUTURE_SLACK = timedelta(minutes=5)  # phone clocks drift
CLAIM_STALE_AFTER = timedelta(minutes=2)

# What the file's first bytes say it is -> the extension Soniox gets in the file name.
FORMAT_EXTENSIONS = {'wav': 'wav', 'mp4': 'm4a', 'aac': 'aac', 'ogg': 'ogg', 'webm': 'webm'}


class VoiceNoteError(Exception):
    """A request the API refuses; `status` and `code` are what the client sees."""

    def __init__(self, message, status=400, code='invalid'):
        super().__init__(message)
        self.message = message
        self.status = status
        self.code = code


def transcription_unavailable():
    return VoiceNoteError(
        'Transcription is unavailable right now. Keep the recording and try again later.',
        503, 'transcription_unavailable',
    )


# --- the file ---------------------------------------------------------------------------------

def sniff_format(data):
    """The audio container from the file's first bytes (wav, mp4, aac, ogg, webm), or None."""
    head = data[:12]
    if head[:4] == b'RIFF' and head[8:12] == b'WAVE':
        return 'wav'
    if head[4:8] == b'ftyp':
        return 'mp4'  # m4a / mp4 / phone "aac in mp4"
    if head[:4] == b'OggS':
        return 'ogg'
    if head[:4] == b'\x1a\x45\xdf\xa3':
        return 'webm'
    if head[:3] == b'ID3' or (len(head) > 1 and head[0] == 0xFF and (head[1] & 0xF6) == 0xF0):
        return 'aac'  # raw ADTS, optionally behind an ID3 tag
    return None


def _wav_seconds(data):
    with wave.open(io.BytesIO(data), 'rb') as wav:
        rate = wav.getframerate()
        return wav.getnframes() / rate if rate else None


def _mp4_boxes(data, start, end):
    """(type, payload start, payload end) of the boxes between start and end."""
    pos = start
    while pos + 8 <= end:
        size, kind = struct.unpack('>I4s', data[pos:pos + 8])
        header = 8
        if size == 1:
            if pos + 16 > end:
                return
            size = struct.unpack('>Q', data[pos + 8:pos + 16])[0]
            header = 16
        elif size == 0:
            size = end - pos
        if size < header or pos + size > end:
            return
        yield kind, pos + header, pos + size
        pos += size


def _mp4_seconds(data):
    """moov/mvhd duration / timescale (both mvhd versions)."""
    for kind, start, end in _mp4_boxes(data, 0, len(data)):
        if kind != b'moov':
            continue
        for inner, payload, payload_end in _mp4_boxes(data, start, end):
            if inner != b'mvhd' or payload_end - payload < 20:
                continue
            if data[payload] == 1:
                timescale, duration = struct.unpack('>IQ', data[payload + 20:payload + 32])
            else:
                timescale, duration = struct.unpack('>II', data[payload + 12:payload + 20])
            return duration / timescale if timescale else None
    return None


def measured_seconds(data, fmt):
    """The real length where it is cheap to read (wav, mp4/m4a); None otherwise (Soniox reports it)."""
    try:
        if fmt == 'wav':
            return _wav_seconds(data)
        if fmt == 'mp4':
            return _mp4_seconds(data)
    except (wave.Error, EOFError, struct.error):
        raise VoiceNoteError('The audio file is damaged or not a supported format.', 400, 'invalid_audio')
    return None


def check_audio(data):
    """(format, measured seconds or None) for a file we accept; VoiceNoteError(400) otherwise."""
    fmt = sniff_format(data)
    if fmt is None:
        raise VoiceNoteError(
            'Unsupported audio. Send m4a, aac, mp4, webm, ogg or wav.', 400, 'invalid_audio',
        )
    seconds = measured_seconds(data, fmt)
    if seconds is not None and seconds > MAX_DURATION_SECONDS + DURATION_SLACK_SECONDS:
        raise VoiceNoteError(
            f'The recording is {seconds:.0f} s long; a voice note can be at most {MAX_DURATION_SECONDS} s.',
            400, 'too_long',
        )
    return fmt, seconds


# --- the note ---------------------------------------------------------------------------------

def _note_for(*, user, workspace, lead, client_uuid, recorded_at, timezone_name=''):
    """The note for this client_uuid, created on the first call (awaiting_upload)."""
    conversation = Conversation.objects.filter(client_uuid=client_uuid).first()
    if conversation is None:
        try:
            with transaction.atomic():
                return Conversation.objects.create(
                    id=uuid.uuid4(),
                    mode=Conversation.Mode.NOTE,
                    client_uuid=client_uuid,
                    workspace=workspace,
                    event=lead.event,  # like linking a lead later: the note takes the lead's event
                    lead=lead,
                    created_by=user,
                    status=Conversation.Status.AWAITING_UPLOAD,
                    transcript_source=Conversation.TranscriptSource.ASYNC,
                    recorded_at=recorded_at,
                    started_at=recorded_at,
                    timezone=timezone_name,
                )
        except IntegrityError:
            # The same phone retried at the same moment and the other request created it.
            conversation = Conversation.objects.filter(client_uuid=client_uuid).first()
            if conversation is None:
                raise
    if (
        conversation.mode != Conversation.Mode.NOTE
        or conversation.created_by_id != user.id
        or conversation.workspace_id != workspace.id
        or conversation.lead_id != lead.id
    ):
        raise VoiceNoteError(
            'This client_uuid is already used for another note. Generate a new one for each recording.',
            409, 'client_uuid_conflict',
        )
    return conversation


def _claim(conversation):
    """Take the note for this request: True when no other request holds it and it has no job yet."""
    now = timezone.now()
    return bool(
        Conversation.objects.filter(id=conversation.id, stt_transcript_id='')
        .filter(
            Q(status=Conversation.Status.AWAITING_UPLOAD)
            | Q(status=Conversation.Status.PROCESSING, updated_at__lt=now - CLAIM_STALE_AFTER)
        )
        .update(status=Conversation.Status.PROCESSING, error_message='', updated_at=now)
    )


def _release(conversation):
    Conversation.objects.filter(id=conversation.id, stt_transcript_id='').update(
        status=Conversation.Status.AWAITING_UPLOAD, updated_at=timezone.now(),
    )


def receive_voice_note(*, user, workspace, lead, client_uuid, recorded_at, duration_seconds, data, filename='',
                       timezone_name=''):
    """
    Accept one uploaded note: returns (conversation, accepted_now). accepted_now is False when an
    earlier request already handed it to Soniox (a retry). timezone_name: the phone's IANA
    timezone, already validated, or ''. Raises VoiceNoteError: 400 bad file, 409
    client_uuid_conflict / upload_in_progress, 503 transcription_unavailable (retryable).
    """
    fmt, measured = check_audio(data)
    conversation = _note_for(user=user, workspace=workspace, lead=lead, client_uuid=client_uuid,
                             recorded_at=recorded_at, timezone_name=timezone_name)
    if conversation.stt_transcript_id:
        return conversation, False
    if not _claim(conversation):
        conversation.refresh_from_db()
        if conversation.stt_transcript_id:
            return conversation, False
        raise VoiceNoteError(
            'This note is being uploaded by another request. Keep the recording and retry in 30 seconds.',
            409, 'upload_in_progress',
        )

    if not stt.is_configured():
        _release(conversation)
        raise transcription_unavailable()
    seconds = measured if measured is not None else float(duration_seconds)
    name = f'{conversation.id}.{FORMAT_EXTENSIONS[fmt]}'
    file_id = transcript_id = None
    try:
        file_id = stt.upload_audio_bytes(data, filename=name)
        transcript_id = stt.submit(
            file_id, speaker_labels=False, reference_id=str(conversation.id), context=context_for(conversation.id),
        )
        Conversation.objects.filter(id=conversation.id).update(
            stt_transcript_id=transcript_id,
            recorded_at=recorded_at,
            started_at=recorded_at,
            ended_at=recorded_at + timedelta(seconds=seconds),
            duration_seconds=seconds,
            updated_at=timezone.now(),
        )
        queue_processing(str(conversation.id), transcript_id, file_id)
    except Exception as exc:
        # Nothing is half-done: drop Soniox's copy and the job id, so a retry starts clean.
        logger.warning('Voice note %s: handing the audio to Soniox failed: %r', conversation.id, exc)
        stt.cleanup(transcript_id=transcript_id, file_id=file_id)
        Conversation.objects.filter(id=conversation.id).update(stt_transcript_id='')
        _release(conversation)
        raise transcription_unavailable() from exc
    conversation.refresh_from_db()
    logger.info('Voice note %s accepted (%s, %.1f s)', conversation.id, fmt, seconds)
    return conversation, True


def queue_processing(conversation_id, transcript_id, file_id):
    """The usual pass, checking back on Soniox's job until it is done."""
    from apps.conversations.tasks import reprocess_conversation

    kwargs = {'transcript_id': transcript_id, 'file_id': file_id}
    if getattr(settings, 'CELERY_TASK_ALWAYS_EAGER', False):
        # Local dev without a worker: don't hold the upload request for the whole transcription.
        threading.Thread(target=_process_in_thread, args=(conversation_id, kwargs), daemon=True).start()
        return
    reprocess_conversation.delay(conversation_id, **kwargs)


def _process_in_thread(conversation_id, kwargs):
    from apps.conversations.tasks import reprocess_conversation

    close_old_connections()
    try:
        reprocess_conversation.apply(args=[conversation_id], kwargs=kwargs)
    finally:
        close_old_connections()
