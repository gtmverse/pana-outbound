"""
The speech-to-text service for the post-session pass and voice notes: Soniox's async API
(services/soniox_async.py), behind a few small calls so the tasks don't deal with Soniox's shapes.

fetch() returns: {'status': queued | processing | completed | error, 'error', 'file_id',
'segments', 'speaker_names', 'language_code', 'audio_duration' (seconds or None)}.
"""
import requests
from django.conf import settings

from apps.conversations.services import soniox_async
from apps.conversations.services.soniox_async import SonioxError

PENDING_STATUSES = ('queued', 'processing')
# What a failed request can raise.
ERRORS = (SonioxError, requests.RequestException)


def is_configured():
    return bool((getattr(settings, 'SONIOX_API_KEY', '') or '').strip())


def upload_audio(path):
    """A local recording -> Soniox file id."""
    return soniox_async.upload_audio(path)


def upload_audio_bytes(data, filename='audio.wav'):
    return soniox_async.upload_audio_bytes(data, filename=filename)


def submit(file_id, speaker_labels=True, reference_id='', context=None):
    """Start a transcription of an uploaded file; returns its id. `context`: services/stt_context.py."""
    return soniox_async.create_transcription(
        file_id, speaker_labels=speaker_labels, reference_id=reference_id, context=context,
    )


def fetch(transcript_id):
    record = soniox_async.get_transcription(transcript_id)
    result = {'status': record.get('status'), 'file_id': record.get('file_id') or ''}
    if result['status'] == 'error':
        result['error'] = ': '.join(filter(None, [record.get('error_type'), record.get('error_message')]))
    elif result['status'] == 'completed':
        transcript = soniox_async.get_transcript(transcript_id)
        tokens = transcript.get('tokens') or []
        segments, speaker_names = soniox_async.segments_from_tokens(tokens, transcript.get('text') or '')
        duration_ms = record.get('audio_duration_ms')
        result.update(segments=segments, speaker_names=speaker_names,
                      language_code=soniox_async.dominant_language(tokens),
                      audio_duration=duration_ms / 1000 if duration_ms else None)
    return result


def cleanup(transcript_id=None, file_id=None):
    """Delete the transcription and the uploaded file at Soniox (never raises)."""
    soniox_async.cleanup(transcription_id=transcript_id, file_id=file_id)
