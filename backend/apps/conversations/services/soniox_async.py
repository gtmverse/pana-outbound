"""Soniox async (file) API, used for the post-session pass and voice notes.

Endpoints, fields and error shapes from Soniox's API reference, checked 2026-10-08:
POST /v1/files (multipart "file") -> id; POST /v1/transcriptions -> id; GET /v1/transcriptions/{id}
(status queued | processing | completed | error); GET /v1/transcriptions/{id}/transcript -> tokens;
DELETE both afterwards (Soniox otherwise keeps them 30 days). Errors carry error_type + error_message.
The API key only travels in the Authorization header and is never logged.
"""
import logging
from pathlib import Path

import requests
from django.conf import settings

from apps.conversations.services.live_transcript import SpeakerNames
from apps.conversations.services.soniox_tokens import (  # noqa: F401 (dominant_language: used via this module)
    dominant_language,
    is_control,
    speaker_of,
    tokens_text,
    words_from_tokens,
)

logger = logging.getLogger(__name__)

API_BASE = 'https://api.soniox.com'
REQUEST_TIMEOUT = 120
DELETE_TIMEOUT = 30


class SonioxError(Exception):
    """Soniox rejected a request or is not configured."""


def api_key():
    key = (getattr(settings, 'SONIOX_API_KEY', '') or '').strip()
    if not key:
        raise SonioxError('SONIOX_API_KEY is not configured.')
    return key


def _headers():
    return {'Authorization': f'Bearer {api_key()}'}


def error_text(response):
    """'HTTP 402 organization_balance_exhausted: <message>' from a Soniox error response."""
    try:
        body = response.json()
    except ValueError:
        body = {}
    if not isinstance(body, dict):
        body = {}
    detail = ': '.join(filter(None, [body.get('error_type'), body.get('error_message') or body.get('message')]))
    return f'HTTP {response.status_code} {detail or response.text[:300]}'.strip()


def _json(response):
    if response.status_code >= 400:
        raise SonioxError(f'Soniox returned {error_text(response)}')
    return response.json()


def upload_audio(path):
    """Upload a local recording; returns the Soniox file id."""
    with open(path, 'rb') as audio:
        return upload_audio_bytes(audio, filename=Path(path).name)


def upload_audio_bytes(data, filename='audio.wav'):
    """Upload audio bytes (or an open file); returns the Soniox file id."""
    response = requests.post(
        f'{API_BASE}/v1/files', headers=_headers(), files={'file': (filename, data)}, timeout=REQUEST_TIMEOUT,
    )
    return _json(response)['id']


def transcription_body(file_id, speaker_labels=True, reference_id='', context=None):
    """
    speaker_labels=False for a voice note: only the staff member speaks. Soniox has no speaker-count
    option. Language hints bias recognition towards settings.SONIOX_LANGUAGE_HINTS without restricting it.
    `context` is services/stt_context.py's object (domain, description, names to spell right).
    """
    body = {
        'model': settings.SONIOX_ASYNC_MODEL,
        'file_id': file_id,
        'enable_speaker_diarization': bool(speaker_labels),
        'enable_language_identification': True,
    }
    hints = list(getattr(settings, 'SONIOX_LANGUAGE_HINTS', None) or [])
    if hints:
        body['language_hints'] = hints
    if reference_id:
        body['client_reference_id'] = str(reference_id)
    if context:
        body['context'] = context
    return body


def create_transcription(file_id, speaker_labels=True, reference_id='', context=None):
    response = requests.post(
        f'{API_BASE}/v1/transcriptions', headers=_headers(),
        json=transcription_body(file_id, speaker_labels, reference_id, context), timeout=REQUEST_TIMEOUT,
    )
    return _json(response)['id']


def get_transcription(transcription_id):
    """The transcription's status record (status, file_id, audio_duration_ms, error_type, error_message)."""
    response = requests.get(f'{API_BASE}/v1/transcriptions/{transcription_id}', headers=_headers(), timeout=REQUEST_TIMEOUT)
    return _json(response)


def get_transcript(transcription_id):
    """{id, text, tokens} of a completed transcription."""
    response = requests.get(
        f'{API_BASE}/v1/transcriptions/{transcription_id}/transcript', headers=_headers(), timeout=REQUEST_TIMEOUT,
    )
    return _json(response)


def _delete(kind, path):
    try:
        response = requests.delete(f'{API_BASE}{path}', headers=_headers(), timeout=DELETE_TIMEOUT)
    except (requests.RequestException, SonioxError) as exc:
        logger.warning('Soniox: deleting %s failed: %s', kind, exc)
        return False
    if response.status_code in (200, 204, 404):  # 404: already gone
        logger.info('Soniox: deleted %s', kind)
        return True
    logger.warning('Soniox: deleting %s failed: %s', kind, error_text(response))
    return False


def cleanup(transcription_id=None, file_id=None):
    """
    Delete the transcription, then the uploaded file. Never raises: a failure is logged, and Soniox
    removes both after 30 days anyway. A transcription still processing can't be deleted.
    """
    if transcription_id:
        _delete(f'transcription {transcription_id}', f'/v1/transcriptions/{transcription_id}')
    if file_id:
        _delete(f'file {file_id}', f'/v1/files/{file_id}')


# --- tokens -> our segments ----------------------------------------------------------------

def segments_from_tokens(tokens, text=''):
    """A completed transcript as (segment dicts, speaker_names): a new segment on every speaker change."""
    speakers = SpeakerNames()
    runs = []
    for token in tokens:
        if is_control(token):
            continue
        label = speaker_of(token)
        if runs and runs[-1][0] == label:
            runs[-1][1].append(token)
        else:
            runs.append((label, [token]))
    segments = []
    for label, run in runs:
        run_text = tokens_text(run)
        if not run_text:
            continue
        segments.append({
            'order': len(segments),
            'speaker_label': label,
            'speaker': speakers.assign(label) if label else '',
            'text': run_text,
            'start_ms': run[0].get('start_ms'),
            'end_ms': run[-1].get('end_ms'),
            'words': words_from_tokens(run),
        })
    if not segments and (text or '').strip():
        segments.append({
            'order': 0, 'speaker_label': '', 'speaker': '', 'text': text.strip(),
            'start_ms': None, 'end_ms': None, 'words': [],
        })
    return segments, speakers.names
