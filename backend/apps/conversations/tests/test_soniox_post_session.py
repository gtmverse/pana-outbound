"""Post-session pass and voice notes on Soniox's async API, against a scripted fake (no network, no credits)."""
import inspect
import io
import uuid

import pytest
import requests
from django.utils import timezone
from django.utils.log import AdminEmailHandler
from rest_framework.test import APIClient

from apps.conversations import tasks
from apps.conversations.models import Conversation, ConversationSegment
from apps.conversations.services import analysis, soniox_async, stt, stt_context, voice_notes

pytestmark = pytest.mark.django_db

API = 'https://api.soniox.com'
LLM_REPLY = {'title': 'Badge pricing', 'summary': 'Visitor asked about badges.', 'key_points': [],
             'action_items': [], 'contact_details': {}, 'interest_level': {'level': 'warm', 'reason': ''},
             'products_or_topics': []}


def tok(text, speaker='1', start=0, language='en'):
    token = {'text': text, 'start_ms': start, 'end_ms': start + 200, 'confidence': 0.95, 'language': language}
    if speaker is not None:
        token['speaker'] = speaker
    return token


TOKENS = [
    tok('Vanak', speaker='2', language='ta'), tok('kam,', speaker='2', start=200, language='ta'),
    tok(' what', speaker='2', start=400), tok(' do', speaker='2', start=600), tok(' you', speaker='2', start=800),
    tok(' sell?', speaker='2', start=1000),
    tok(' Event', speaker='1', start=1400), tok(' badges.', speaker='1', start=1600),
]


class Response:
    def __init__(self, status, body=None):
        self.status_code = status
        self._body = body
        self.text = '' if body is None else str(body)
        self.content = b'' if body is None else b'x'

    def json(self):
        if self._body is None:
            raise ValueError('no body')
        return self._body


class FakeSonioxAPI:
    """Answers the requests soniox_async makes and records them (key included, to check the header)."""

    def __init__(self):
        self.calls = []
        self.statuses = ['queued', 'processing', 'completed']
        self.tokens = list(TOKENS)
        self.text = ''
        self.fail = {}  # 'upload' | 'create' | 'transcript' | 'delete_file' -> Response
        self.record = {'audio_duration_ms': 47200}

    def post(self, url, headers=None, json=None, files=None, timeout=None):
        if url == f'{API}/v1/files':
            name, data = files['file']
            body = data.read() if hasattr(data, 'read') else data
            self.calls.append(('upload', headers, name, len(body)))
            return self.fail.get('upload') or Response(201, {'id': 'file-1'})
        assert url == f'{API}/v1/transcriptions', url
        self.calls.append(('create', headers, json))
        return self.fail.get('create') or Response(201, {'id': 'tx-1', 'status': 'queued'})

    def get(self, url, headers=None, timeout=None):
        if url.endswith('/transcript'):
            self.calls.append(('transcript', url))
            return self.fail.get('transcript') or Response(200, {'id': 'tx-1', 'text': self.text, 'tokens': self.tokens})
        self.calls.append(('status', url))
        status = self.statuses.pop(0) if len(self.statuses) > 1 else self.statuses[0]
        body = {'id': 'tx-1', 'status': status, 'file_id': 'file-1', **self.record}
        if status == 'error':
            body.update(error_type='invalid_audio', error_message='Audio file is corrupt.')
        return Response(200, body)

    def delete(self, url, headers=None, timeout=None):
        kind = 'delete_file' if '/v1/files/' in url else 'delete_transcription'
        self.calls.append((kind, url))
        return self.fail.get(kind) or Response(204)

    def kinds(self):
        return [c[0] for c in self.calls]


@pytest.fixture
def soniox(settings, monkeypatch):
    settings.SONIOX_API_KEY = 'test-soniox-key'
    settings.SONIOX_ASYNC_MODEL = 'stt-async-v5'
    settings.SONIOX_LANGUAGE_HINTS = ['en', 'ta']
    fake = FakeSonioxAPI()
    for method in ('post', 'get', 'delete'):
        monkeypatch.setattr(soniox_async.requests, method, getattr(fake, method))
    monkeypatch.setattr(tasks, 'POLL_SECONDS', 0)
    monkeypatch.setattr(analysis, 'llm_json_chat', lambda *, system, user: LLM_REPLY)
    # Run the chained task in place instead of sending it to a broker.
    monkeypatch.setattr(tasks.reprocess_conversation, 'delay',
                        lambda *args, **kwargs: tasks.reprocess_conversation.apply(args=args, kwargs=kwargs))
    return fake


@pytest.fixture
def conversation(member):
    conversation = Conversation.objects.create(
        event=member.event, created_by=member.user, status=Conversation.Status.PROCESSING,
        speaker_names={'1': 'Person 1'},
    )
    ConversationSegment.objects.create(conversation=conversation, order=0, speaker_label='1', speaker='Person 1',
                                       text='live one')
    return conversation


@pytest.fixture
def wav(tmp_path):
    path = tmp_path / 'c.wav'
    path.write_bytes(b'RIFF' + bytes(100))
    return path


def test_the_soniox_defaults_are_v5_models_with_english_and_tamil_hints():
    from project.settings import base

    assert (base.SONIOX_LIVE_MODEL, base.SONIOX_ASYNC_MODEL) == ('stt-rt-v5', 'stt-async-v5')
    assert base.SONIOX_LANGUAGE_HINTS == ['en', 'ta']


def test_the_recording_is_uploaded_transcribed_stored_and_then_deleted_at_soniox(conversation, soniox, wav):
    tasks.start_post_session(conversation.id, str(wav))

    conversation.refresh_from_db()
    upload, create = soniox.calls[0], soniox.calls[1]
    assert upload == ('upload', {'Authorization': 'Bearer test-soniox-key'}, 'c.wav', 104)
    assert create[2] == {
        'model': 'stt-async-v5', 'file_id': 'file-1', 'enable_speaker_diarization': True,
        'enable_language_identification': True, 'language_hints': ['en', 'ta'],
        'client_reference_id': str(conversation.id),
        'context': stt_context.conversation_context(conversation),
    }
    assert create[2]['context']['text'] == stt_context.BOOTH_TEXT
    assert 'Pana Outbound' in create[2]['context']['terms']
    # Polled until completed, then the transcript, then both deleted (transcription first).
    assert soniox.kinds()[2:] == ['status', 'status', 'status', 'transcript', 'delete_transcription', 'delete_file']
    assert soniox.calls[-2:] == [('delete_transcription', f'{API}/v1/transcriptions/tx-1'),
                                 ('delete_file', f'{API}/v1/files/file-1')]

    assert conversation.status == Conversation.Status.READY
    assert conversation.error_message == ''
    assert conversation.stt_transcript_id == 'tx-1'
    assert conversation.transcript_source == Conversation.TranscriptSource.ASYNC
    assert conversation.language_code == 'en'
    # Person 1 / Person 2 by order of first speech, whatever Soniox's numbers.
    assert conversation.speaker_names == {'2': 'Person 1', '1': 'Person 2'}
    assert [(s.speaker_label, s.speaker, s.text, s.source) for s in conversation.segments.order_by('order')] == [
        ('2', 'Person 1', 'Vanakkam, what do you sell?', 'async'),
        ('1', 'Person 2', 'Event badges.', 'async'),
    ]
    assert conversation.segments.get(order=0).words[0]['text'] == 'Vanakkam,'
    assert conversation.analysis['summary'] == 'Visitor asked about badges.'


def test_discarded_after_stop_the_pass_only_deletes_sonioxs_copy(conversation, soniox, wav):
    conversation_id = conversation.id
    conversation.delete()  # "Discard" while the recording was being handed over

    tasks.start_post_session(conversation_id, str(wav))

    assert 'create' not in soniox.kinds()  # nothing transcribed for a recording nobody keeps
    assert soniox.kinds()[-1] == 'delete_file'


def test_discarded_during_the_analysis_the_pass_ends_quietly(conversation, soniox, monkeypatch):
    def analyse_then_discard(*, system, user):
        Conversation.objects.filter(id=conversation.id).delete()
        return LLM_REPLY

    monkeypatch.setattr(analysis, 'llm_json_chat', analyse_then_discard)

    result = tasks.reprocess_conversation.apply(args=[str(conversation.id)], kwargs={'file_id': 'file-1'})

    assert result.successful()
    assert not Conversation.objects.filter(id=conversation.id).exists()
    assert soniox.kinds()[-2:] == ['delete_transcription', 'delete_file']


def test_a_failed_transcription_keeps_the_live_segments_and_still_deletes(conversation, soniox):
    soniox.statuses = ['error']

    tasks.reprocess_conversation.apply(args=[str(conversation.id)], kwargs={'file_id': 'file-1'})

    conversation.refresh_from_db()
    assert conversation.status == Conversation.Status.READY
    assert conversation.transcript_source == Conversation.TranscriptSource.LIVE
    assert [s.text for s in conversation.segments.all()] == ['live one']
    assert conversation.error_message == 'Post-session transcription failed: invalid_audio: Audio file is corrupt.'
    assert soniox.kinds()[-2:] == ['delete_transcription', 'delete_file']


def test_an_http_error_is_reported_and_the_uploaded_file_is_still_deleted(conversation, soniox):
    soniox.fail['create'] = Response(402, {'error_type': 'organization_balance_exhausted',
                                           'error_message': 'Add credits.'})

    tasks.reprocess_conversation.apply(args=[str(conversation.id)], kwargs={'file_id': 'file-1'})

    conversation.refresh_from_db()
    assert conversation.status == Conversation.Status.READY
    assert conversation.error_message == (
        'Post-session transcription failed: Soniox returned HTTP 402 organization_balance_exhausted: Add credits.'
    )
    assert 'test-soniox-key' not in conversation.error_message
    assert soniox.kinds()[-1] == 'delete_file' and 'delete_transcription' not in soniox.kinds()


def test_a_failed_upload_is_reported_like_today(conversation, soniox, wav):
    soniox.fail['upload'] = Response(500, {'error_type': 'internal_error', 'error_message': 'Try again.'})

    tasks.start_post_session(conversation.id, str(wav))

    conversation.refresh_from_db()
    assert 'skipped: the recording was not uploaded' in conversation.error_message
    assert conversation.status == Conversation.Status.READY
    assert [s.text for s in conversation.segments.all()] == ['live one']


def test_a_failed_delete_is_only_logged(conversation, soniox, caplog):
    soniox.fail['delete_file'] = Response(500, {'error_type': 'internal_error', 'error_message': 'Later.'})

    tasks.reprocess_conversation.apply(args=[str(conversation.id)], kwargs={'file_id': 'file-1'})

    conversation.refresh_from_db()
    assert conversation.status == Conversation.Status.READY and conversation.error_message == ''
    assert 'deleting file file-1 failed: HTTP 500 internal_error: Later.' in caplog.text


def test_on_a_worker_a_pending_transcription_is_checked_later_and_not_deleted_yet(conversation, soniox, monkeypatch):
    from celery.exceptions import Retry

    soniox.statuses = ['processing']
    retries = []

    def fake_retry(**kwargs):
        retries.append(kwargs)
        raise Retry()

    monkeypatch.setattr(tasks.reprocess_conversation, 'retry', fake_retry)
    with pytest.raises(Retry):
        # Positional conversation_id, as start_post_session and voice notes queue it.
        tasks.reprocess_conversation.run(str(conversation.id), file_id='file-1')

    assert retries == [{'args': [str(conversation.id)], 'kwargs': {'transcript_id': 'tx-1', 'file_id': 'file-1'},
                        'countdown': tasks.POLL_SECONDS}]
    # What Celery checks before queueing the retry: each argument given once (staging rejected
    # the task with "got multiple values for argument 'conversation_id'").
    inspect.signature(tasks.reprocess_conversation.run).bind(*retries[0]['args'], **retries[0]['kwargs'])
    assert not any(kind.startswith('delete') for kind in soniox.kinds())

    # The retry finds it completed (without submitting again) and deletes both.
    soniox.statuses = ['completed']
    tasks.reprocess_conversation.run(*retries[0]['args'], **retries[0]['kwargs'])
    assert soniox.kinds().count('create') == 1
    assert soniox.kinds()[-2:] == ['delete_transcription', 'delete_file']
    conversation.refresh_from_db()
    assert conversation.transcript_source == Conversation.TranscriptSource.ASYNC


def _upload_note(member, lead, monkeypatch, audio):
    """POST voice-notes/upload/ with the polling pass run in place (no broker, no thread)."""
    monkeypatch.setattr(voice_notes, 'queue_processing', lambda cid, tid, file_id: tasks.reprocess_conversation.apply(
        args=[cid], kwargs={'transcript_id': tid, 'file_id': file_id}))
    monkeypatch.setattr(AdminEmailHandler, 'emit', lambda self, record: None)  # 5xx mail crashes on 3.14
    client = APIClient()
    client.force_authenticate(user=member.user)
    file = io.BytesIO(audio)
    file.name = 'n.webm'
    return client.post(f'/api/v1/{member.workspace.id}/voice-notes/upload/', {
        'client_uuid': str(uuid.uuid4()), 'lead_id': str(lead.id), 'recorded_at': timezone.now().isoformat(),
        'duration_seconds': '45', 'audio': file,
    }, format='multipart')


WEBM = b'\x1a\x45\xdf\xa3' + bytes(60)


def test_an_uploaded_voice_note_goes_to_soniox_without_diarization_and_nothing_stays(
        member, make_lead, soniox, monkeypatch):
    lead = make_lead(member.workspace, member.event)
    soniox.tokens = [tok('Call', speaker=None), tok(' Priya', speaker=None, start=200), tok(' tomorrow.', speaker=None, start=400)]

    response = _upload_note(member, lead, monkeypatch, WEBM)

    assert response.status_code == 202, response.content
    note = Conversation.objects.get(id=response.json()['conversation_id'])
    assert soniox.calls[0] == ('upload', {'Authorization': 'Bearer test-soniox-key'}, f'{note.id}.webm', len(WEBM))
    assert soniox.calls[1][2]['enable_speaker_diarization'] is False
    assert soniox.calls[1][2]['context']['text'] == stt_context.NOTE_TEXT
    assert note.status == Conversation.Status.READY
    assert note.duration_seconds == 47.2  # Soniox's audio_duration_ms replaces the declared 45 s
    assert note.speaker_names == {}
    assert [(s.speaker, s.text) for s in note.segments.all()] == [('', 'Call Priya tomorrow.')]
    # Soniox's copy is deleted after the transcript is fetched.
    assert soniox.kinds()[-2:] == ['delete_transcription', 'delete_file']


def test_soniox_down_at_upload_is_a_retryable_503_and_no_note_is_failed(member, make_lead, soniox, monkeypatch):
    lead = make_lead(member.workspace, member.event)
    monkeypatch.setattr(soniox_async.requests, 'post', lambda *a, **kw: (_ for _ in ()).throw(
        requests.ConnectionError('Soniox unreachable')))

    response = _upload_note(member, lead, monkeypatch, WEBM)

    assert (response.status_code, response.json()['code']) == (503, 'transcription_unavailable')
    note = Conversation.objects.get()
    assert note.status == Conversation.Status.AWAITING_UPLOAD  # waits for the phone's retry


def test_a_one_speaker_final_pass_replaces_two_live_speakers_with_one(conversation, soniox):
    """The live labels (Person 1 + Person 2 here) are replaced by the final pass, which heard one voice."""
    ConversationSegment.objects.create(conversation=conversation, order=1, speaker_label='2', speaker='Person 2',
                                       text='live two')
    soniox.tokens = [tok('Hello,', speaker='1'), tok(' I', speaker='1', start=200), tok(' run', speaker='1', start=400),
                     tok(' this', speaker='1', start=600), tok(' booth.', speaker='1', start=800)]

    tasks.reprocess_conversation.apply(args=[str(conversation.id)], kwargs={'file_id': 'file-1'})

    conversation.refresh_from_db()
    assert conversation.transcript_source == Conversation.TranscriptSource.ASYNC
    assert conversation.speaker_names == {'1': 'Person 1'}
    assert [(s.speaker, s.text, s.source) for s in conversation.segments.order_by('order')] == [
        ('Person 1', 'Hello, I run this booth.', 'async'),
    ]


def test_no_transcript_at_all_marks_failed(member, soniox, monkeypatch):
    conversation = Conversation.objects.create(event=member.event, status=Conversation.Status.PROCESSING)
    soniox.tokens, soniox.text = [], ''
    calls = []
    monkeypatch.setattr(analysis, 'llm_json_chat', lambda **kwargs: calls.append(kwargs))

    tasks.reprocess_conversation.apply(args=[str(conversation.id)], kwargs={'file_id': 'file-1'})

    conversation.refresh_from_db()
    assert conversation.status == Conversation.Status.FAILED
    assert conversation.error_message == tasks.NO_SPEECH_ERROR
    assert calls == []


def test_without_a_title_from_the_ai_the_title_stays_empty(conversation, soniox, monkeypatch):
    monkeypatch.setattr(analysis, 'llm_json_chat', lambda *, system, user: {'summary': 'Asked about badges.'})

    tasks._finish_with_analysis(conversation.id, '')

    conversation.refresh_from_db()
    assert (conversation.title, conversation.analysis['title']) == ('', '')


def test_an_analysis_failure_still_marks_ready(conversation, soniox, monkeypatch):
    def broken(*, system, user):
        raise RuntimeError('No AI provider configured')

    monkeypatch.setattr(analysis, 'llm_json_chat', broken)

    tasks.reprocess_conversation.apply(args=[str(conversation.id)], kwargs={'file_id': 'file-1'})

    conversation.refresh_from_db()
    assert conversation.status == Conversation.Status.READY
    assert conversation.analysis == {}
    assert 'AI analysis failed: No AI provider configured' in conversation.error_message


def test_normalise_analysis_forces_the_stored_shape():
    assert analysis.normalise_analysis('not a dict') == {
        'title': '',
        'summary': '',
        'key_points': [],
        'action_items': [],
        'contact_details': {'name': None, 'company': None, 'phone': None, 'email': None, 'role': None,
                            'said_by': None},
        'interest_level': {'level': None, 'reason': ''},
        'products_or_topics': [],
        'suggested_interested_in': [],
        'lead_fields': {},
        'demo': {'requested': False, 'date': None, 'time': None, 'duration_minutes': None, 'attendees': [],
                 'notes': '', 'said_as': '', 'confidence': None},
        'budget_as_said': None,
        'speaker_names': {},
    }
    shaped =analysis.normalise_analysis({'contact_details': {'name': 'Priya', 'company': 'Acme', 'role': 'Ops lead'}})
    assert shaped['contact_details'] == {
        'name': 'Priya', 'company': 'Acme', 'phone': None, 'email': None, 'role': 'Ops lead', 'said_by': None,
    }
    assert analysis.normalise_analysis({'interest_level': {'level': 'lukewarm'}})['interest_level']['level'] is None


def test_without_a_key_nothing_is_sent():
    with pytest.raises(soniox_async.SonioxError, match='not configured'):
        soniox_async.upload_audio_bytes(b'x')
    assert stt.is_configured() is False


def test_segments_without_tokens_keep_the_plain_text():
    segments, names = soniox_async.segments_from_tokens([], 'Just text')
    assert (segments, names) == ([{'order': 0, 'speaker_label': '', 'speaker': '', 'text': 'Just text',
                                   'start_ms': None, 'end_ms': None, 'words': []}], {})
