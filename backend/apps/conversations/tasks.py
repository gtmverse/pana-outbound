import logging
import time

from celery import shared_task
from celery.exceptions import MaxRetriesExceededError, Retry
from django.db import transaction
from django.utils import timezone

from apps.conversations.models import Conversation, ConversationSegment
from apps.conversations.services import stt
from apps.conversations.services.analysis import analyse_segments
from apps.conversations.services.lead_sync import sync_conversation_to_lead
from apps.conversations.services.recording_time import recorded_local
from apps.conversations.services.sessions import discard_recording
from apps.conversations.services.speaker_naming import lead_name, name_speakers, person_name
from apps.conversations.services.stt_context import context_for
from apps.conversations.services.workspace_tags import workspace_tag_titles

logger = logging.getLogger(__name__)

POLL_SECONDS = 5
POLL_MAX_RETRIES = 180  # ~15 minutes of polling
PENDING_STATUSES = stt.PENDING_STATUSES
NO_SPEECH_ERROR = 'No speech captured: nothing in the recording could be transcribed.'


def start_post_session(conversation_id, audio_path):
    """
    Upload the recording to Soniox and queue the post-session pass.

    Called by the consumer (in a worker thread) on the web process, which has the WAV on
    disk; the Celery worker runs elsewhere, so it only ever gets Soniox's file id. Nothing
    reads the WAV after this hand-over, so it is deleted here, whether the upload worked or
    not (kept with DEBUG on).
    """
    file_id = None
    try:
        file_id = stt.upload_audio(audio_path)
    except (*stt.ERRORS, OSError) as exc:
        logger.warning('Conversation %s: uploading the recording failed: %s', conversation_id, exc)
    finally:
        discard_recording(conversation_id, audio_path)
    reprocess_conversation.delay(str(conversation_id), file_id=file_id)


@shared_task(bind=True, max_retries=POLL_MAX_RETRIES, name='apps.conversations.tasks.reprocess_conversation')
def reprocess_conversation(self, conversation_id, file_id=None, transcript_id=None):
    """
    Post-session pass: re-transcribe the recording with Soniox's async API (multilingual,
    speaker labels), replace the live segments, then run the AI analysis. If the async pass
    fails, the live segments are kept and still analysed. A voice note takes the same path
    without speaker labels; it has no live segments.

    file_id is the uploaded audio at Soniox; transcript_id an already started transcription.
    Soniox's transcription and file are deleted once the pass has finished, whatever the outcome.
    """
    mode = Conversation.objects.filter(id=conversation_id).values_list('mode', flat=True).first()
    if mode is None:
        # Discarded after Stop, before this pass ran: only Soniox's copy is left to delete.
        stt.cleanup(transcript_id=transcript_id, file_id=file_id)
        return
    note = mode == Conversation.Mode.NOTE
    label = 'Transcription' if note else 'Post-session transcription'

    async_error = ''
    finished = True  # False only when a retry will check back later (then that run cleans up)
    try:
        if file_id and not transcript_id:
            transcript_id = stt.submit(
                file_id, speaker_labels=not note, reference_id=conversation_id,
                context=context_for(conversation_id),  # names as of now: a lead linked after Stop counts
            )
            Conversation.objects.filter(id=conversation_id).update(stt_transcript_id=transcript_id)
        if transcript_id:
            transcript = stt.fetch(transcript_id)
            if self.request.is_eager:
                # Eager runs (local dev without Redis) can't retry later, so poll in place.
                for _ in range(POLL_MAX_RETRIES):
                    if transcript.get('status') not in PENDING_STATUSES:
                        break
                    time.sleep(POLL_SECONDS)
                    transcript = stt.fetch(transcript_id)
            file_id = file_id or transcript.get('file_id')
            if transcript.get('status') in PENDING_STATUSES:
                if self.request.is_eager:
                    raise MaxRetriesExceededError()
                # On a worker, check back later instead of holding the worker while Soniox runs. The
                # file id goes along, so the file is deleted even if a later poll fails. args is
                # given explicitly: retry() otherwise reuses the first call's args, and callers pass
                # conversation_id positionally, so it would arrive twice and Celery rejects the task.
                raise self.retry(
                    args=[conversation_id],
                    kwargs={'transcript_id': transcript_id, 'file_id': file_id},
                    countdown=POLL_SECONDS,
                )
            if transcript.get('status') == 'completed':
                _replace_with_async_segments(conversation_id, transcript)
            else:
                async_error = f'{label} failed: {transcript.get("error") or transcript.get("status")}'
        elif not file_id:
            async_error = f'{label} skipped: the recording was not uploaded.'
    except Retry:
        finished = False
        raise
    except MaxRetriesExceededError:
        async_error = f'{label} timed out.'
    except stt.ERRORS as exc:
        async_error = f'{label} failed: {exc}'
    finally:
        if finished:
            stt.cleanup(transcript_id=transcript_id, file_id=file_id)

    if async_error:
        logger.warning('Conversation %s: %s', conversation_id, async_error)
    _finish_with_analysis(conversation_id, async_error)


def _replace_with_async_segments(conversation_id, transcript):
    """`transcript` is stt.fetch()'s completed result."""
    segments, speaker_names = transcript['segments'], transcript['speaker_names']
    if not segments:
        return  # nothing better than the live turns
    with transaction.atomic():
        conversation = Conversation.objects.select_for_update().filter(id=conversation_id).first()
        if conversation is None:
            return  # discarded while Soniox was transcribing
        conversation.segments.all().delete()
        ConversationSegment.objects.bulk_create([
            ConversationSegment(conversation=conversation, source=ConversationSegment.Source.ASYNC, **segment)
            for segment in segments
        ])
        conversation.speaker_names = speaker_names
        conversation.speaker_meta = {}  # new labels: names are worked out again after the analysis
        conversation.transcript_source = Conversation.TranscriptSource.ASYNC
        conversation.language_code = transcript.get('language_code') or ''
        update_fields = ['speaker_names', 'speaker_meta', 'transcript_source', 'language_code', 'updated_at']
        if conversation.mode == Conversation.Mode.NOTE and transcript.get('audio_duration'):
            # The real length of the file, rather than what the phone declared.
            conversation.duration_seconds = float(transcript['audio_duration'])
            update_fields.append('duration_seconds')
        conversation.save(update_fields=update_fields)


def _finish_with_analysis(conversation_id, async_error):
    conversation = Conversation.objects.select_related('event', 'created_by', 'lead').filter(id=conversation_id).first()
    if conversation is None:
        logger.info('Conversation %s was discarded during the post-session pass', conversation_id)
        return
    segments = list(conversation.segments.order_by('order'))
    errors = [async_error] if async_error else []
    if not segments:
        conversation.status = Conversation.Status.FAILED
        conversation.error_message = ' '.join(errors + [NO_SPEECH_ERROR])
        conversation.save(update_fields=['status', 'error_message', 'updated_at'])
        return

    previous_analysis = dict(conversation.analysis or {})
    analysed = False
    try:
        conversation.analysis = analyse_segments(
            segments, note=conversation.mode == Conversation.Mode.NOTE, recorded=recorded_local(conversation),
            recorder_name=person_name(conversation.created_by),
            lead_name=lead_name(conversation.lead) if conversation.lead_id else '',
            tag_titles=workspace_tag_titles(conversation.workspace_id),
        )
        conversation.title = conversation.analysis.get('title') or ''
        analysed = True
    except Exception as exc:
        logger.exception('Conversation %s: analysis failed', conversation_id)
        errors.append(f'AI analysis failed: {exc}')
    conversation.status = Conversation.Status.READY
    conversation.error_message = ' '.join(errors)
    # A plain UPDATE, so a recording discarded while the AI ran just matches no row.
    saved = Conversation.objects.filter(id=conversation_id).update(
        analysis=conversation.analysis, title=conversation.title, status=conversation.status,
        error_message=conversation.error_message, updated_at=timezone.now(),
    )
    if not saved:
        logger.info('Conversation %s was discarded during the analysis', conversation_id)
        return

    if analysed:
        # Before the lead update, so its "said by" text uses the names. Re-reads the lead itself.
        name_speakers(conversation_id)

    # A lead may have been linked while the analysis ran (PATCH .../lead/ only stores it then).
    conversation.lead_id = Conversation.objects.filter(id=conversation_id).values_list('lead_id', flat=True).first()
    if analysed and conversation.lead_id:
        try:
            sync_conversation_to_lead(conversation_id, previous_analysis)
        except Exception as exc:
            # The conversation itself is fine; only the lead update is lost (and rolled back).
            logger.exception('Conversation %s: updating lead %s failed', conversation_id, conversation.lead_id)
            conversation.error_message = ' '.join(filter(None, [conversation.error_message, f'Lead update failed: {exc}']))
            conversation.save(update_fields=['error_message', 'updated_at'])
