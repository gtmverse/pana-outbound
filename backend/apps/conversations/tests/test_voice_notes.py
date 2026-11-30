"""Quick voice notes: one upload -> straight to Soniox -> the usual pass -> lead sync.

Soniox is faked (no network, no credits); nothing of the audio may be stored on our side.
"""
import io
import os
import struct
import uuid
import wave
from datetime import timedelta

import pytest
import requests
from django.core.files.uploadedfile import TemporaryUploadedFile
from django.utils import timezone
from rest_framework.test import APIClient

from apps.conversations import tasks
from apps.conversations.models import Conversation
from apps.conversations.services import analysis, stt, voice_notes
from apps.conversations.services.lead_sync import ACTIVITY_ACTION
from apps.leads.models import Lead, Person
from apps.leads.models.activity import LeadActivity
from apps.leads.models.note import LeadNote
from apps.workspaces.models import WorkspaceMembership

pytestmark = pytest.mark.django_db

MIB = 1024 * 1024


# --- audio samples --------------------------------------------------------------------------

def wav_bytes(seconds, rate=8000):
    buffer = io.BytesIO()
    with wave.open(buffer, 'wb') as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(rate)
        wav.writeframes(bytes(int(seconds * rate) * 2))
    return buffer.getvalue()


def box(kind, payload):
    return struct.pack('>I4s', 8 + len(payload), kind) + payload


def m4a_bytes(seconds, version=0, padding=1000):
    """ftyp + moov/mvhd (duration in a 1000 Hz timescale) + some 'audio'."""
    if version == 1:
        mvhd = bytes([1, 0, 0, 0]) + bytes(16) + struct.pack('>IQ', 1000, int(seconds * 1000)) + bytes(80)
    else:
        mvhd = bytes(4) + bytes(8) + struct.pack('>II', 1000, int(seconds * 1000)) + bytes(80)
    return box(b'ftyp', b'M4A \x00\x00\x02\x00isomiso2') + box(b'moov', box(b'mvhd', mvhd)) + box(b'mdat', bytes(padding))


SAMPLES = {
    'm4a': m4a_bytes(45),
    'wav': wav_bytes(3),
    'webm': b'\x1a\x45\xdf\xa3' + bytes(200),
    'ogg': b'OggS' + bytes(200),
    'aac': b'\xff\xf1\x50\x80' + bytes(200),
}


# --- fixtures -------------------------------------------------------------------------------

@pytest.fixture(autouse=True)
def no_admin_error_mail(monkeypatch):
    """
    Django logs every 5xx response to AdminEmailHandler, which renders the debug page; under the
    test client that crashes on Python 3.14 (Context.__copy__). The 503s here are expected answers.
    """
    from django.utils.log import AdminEmailHandler

    monkeypatch.setattr(AdminEmailHandler, 'emit', lambda self, record: None)


class FakeSoniox:
    """stt's upload/submit/cleanup, recorded; `fail_upload` / `fail_submit` make them raise."""

    def __init__(self):
        self.uploaded, self.submitted, self.cleaned = [], [], []
        self.fail_upload = self.fail_submit = None

    def upload_audio_bytes(self, data, filename='audio.wav'):
        if self.fail_upload:
            raise self.fail_upload
        self.uploaded.append((filename, len(data)))
        return f'file-{len(self.uploaded)}'

    def submit(self, file_id, speaker_labels=True, reference_id='', context=None):
        if self.fail_submit:
            raise self.fail_submit
        self.submitted.append({'ref': file_id, 'speaker_labels': speaker_labels, 'reference_id': reference_id,
                               'context': context})
        return f'tx-{len(self.submitted)}'

    def cleanup(self, transcript_id=None, file_id=None):
        self.cleaned.append((transcript_id, file_id))


@pytest.fixture(autouse=True)
def provider(settings, monkeypatch):
    settings.SONIOX_API_KEY = 'test-soniox-key'
    fake = FakeSoniox()
    for name in ('upload_audio_bytes', 'submit', 'cleanup'):
        monkeypatch.setattr(stt, name, getattr(fake, name))
    return fake


@pytest.fixture(autouse=True)
def queued(monkeypatch):
    """The polling pass the upload queued; the processing tests run it themselves."""
    calls = []
    monkeypatch.setattr(voice_notes, 'queue_processing', lambda *args: calls.append(args))
    return calls


@pytest.fixture
def lead(member, make_lead):
    return make_lead(member.workspace, member.event)


def client_for(user):
    client = APIClient()
    client.force_authenticate(user=user)
    return client


def upload_url(workspace_id):
    return f'/api/v1/{workspace_id}/voice-notes/upload/'


def form(lead, audio=None, name='note.m4a', **overrides):
    data = {
        'client_uuid': str(uuid.uuid4()),
        'lead_id': str(lead.id),
        'recorded_at': (timezone.now() - timedelta(hours=2)).isoformat(),
        'duration_seconds': '45.0',
        'audio': (name, SAMPLES['m4a'] if audio is None else audio),
    }
    data.update(overrides)
    return {key: value for key, value in data.items() if value is not None}


def upload(member, data, user=None, workspace_id=None):
    payload = dict(data)
    if 'audio' in payload:
        name, content = payload['audio']
        payload['audio'] = io.BytesIO(content)
        payload['audio'].name = name
    return client_for(user or member.user).post(upload_url(workspace_id or member.workspace.id), payload,
                                                format='multipart')


# --- accepting a note -----------------------------------------------------------------------

def test_an_upload_goes_straight_to_the_provider_and_is_accepted(member, lead, provider, queued):
    data = form(lead)

    response = upload(member, data)

    assert response.status_code == 202, response.content
    note = Conversation.objects.get(client_uuid=data['client_uuid'])
    assert response.json() == {
        'conversation_id': str(note.id), 'client_uuid': data['client_uuid'], 'status': 'processing',
        'duration_seconds': 45.0,
    }
    assert provider.uploaded == [(f'{note.id}.m4a', len(SAMPLES['m4a']))]
    [job] = provider.submitted
    assert (job['ref'], job['speaker_labels'], job['reference_id']) == ('file-1', False, str(note.id))
    assert 'Pana Outbound' in job['context']['terms']
    assert queued == [(str(note.id), 'tx-1', 'file-1')]
    assert note.mode == Conversation.Mode.NOTE
    assert note.status == Conversation.Status.PROCESSING
    assert note.stt_transcript_id == 'tx-1'
    assert (note.lead_id, note.workspace_id, note.event_id, note.created_by_id) == (
        lead.id, member.workspace.id, member.event.id, member.user.id,
    )
    assert note.recorded_at == note.started_at
    assert note.ended_at - note.started_at == timedelta(seconds=45)
    assert note.consent_confirmed_at is None  # only the staff member speaks
    assert provider.cleaned == []


def test_a_retry_after_acceptance_is_the_same_note_and_sends_nothing_again(member, lead, provider, queued):
    data = form(lead)

    first = upload(member, data)
    second = upload(member, data)

    assert (first.status_code, second.status_code) == (202, 200)
    assert first.json() == second.json()
    assert Conversation.objects.filter(client_uuid=data['client_uuid']).count() == 1
    assert len(provider.uploaded) == len(provider.submitted) == len(queued) == 1


def test_a_retry_after_the_note_finished_reports_its_status(member, lead, queued):
    data = form(lead)
    upload(member, data)
    Conversation.objects.filter(client_uuid=data['client_uuid']).update(status=Conversation.Status.READY)

    response = upload(member, data)

    assert (response.status_code, response.json()['status']) == (200, 'ready')


def test_a_retry_while_another_request_is_uploading_must_keep_the_file(member, lead, provider):
    data = form(lead)
    Conversation.objects.create(
        mode=Conversation.Mode.NOTE, client_uuid=data['client_uuid'], workspace=member.workspace, lead=lead,
        created_by=member.user, status=Conversation.Status.PROCESSING,
    )

    response = upload(member, data)

    assert response.status_code == 409
    assert response.json()['code'] == 'upload_in_progress'
    assert provider.uploaded == []


def test_a_claim_left_by_a_dead_request_is_taken_over(member, lead, provider, queued):
    data = form(lead)
    note = Conversation.objects.create(
        mode=Conversation.Mode.NOTE, client_uuid=data['client_uuid'], workspace=member.workspace, lead=lead,
        created_by=member.user, status=Conversation.Status.PROCESSING,
    )
    Conversation.objects.filter(id=note.id).update(updated_at=timezone.now() - timedelta(minutes=3))

    response = upload(member, data)

    assert response.status_code == 202
    assert len(provider.submitted) == 1


@pytest.mark.parametrize('failure', ['upload', 'submit', 'queue'])
def test_when_the_provider_or_the_queue_fails_it_is_retryable_and_leaves_nothing_behind(
        failure, member, lead, provider, monkeypatch):
    data = form(lead)
    if failure == 'upload':
        provider.fail_upload = requests.ConnectionError('Soniox unreachable')
    elif failure == 'submit':
        provider.fail_submit = stt.SonioxError('Soniox returned HTTP 503 internal_error')
    else:
        def broker_down(*args):
            raise ConnectionError('broker unreachable')

        monkeypatch.setattr(voice_notes, 'queue_processing', broker_down)

    response = upload(member, data)

    assert response.status_code == 503
    assert response.json()['code'] == 'transcription_unavailable'
    note = Conversation.objects.get(client_uuid=data['client_uuid'])
    assert (note.status, note.stt_transcript_id) == (Conversation.Status.AWAITING_UPLOAD, '')
    # The provider's half-made copy is dropped (none when the upload itself failed).
    assert provider.cleaned == {
        'upload': [(None, None)], 'submit': [(None, 'file-1')], 'queue': [('tx-1', 'file-1')],
    }[failure]

    # The phone kept the file and retries: now it goes through.
    provider.fail_upload = provider.fail_submit = None
    monkeypatch.setattr(voice_notes, 'queue_processing', lambda *args: None)
    assert upload(member, data).status_code == 202
    assert Conversation.objects.filter(client_uuid=data['client_uuid']).count() == 1


def test_without_a_provider_key_the_upload_is_retryable(settings, member, lead, provider):
    settings.SONIOX_API_KEY = ''

    response = upload(member, form(lead))

    assert (response.status_code, response.json()['code']) == (503, 'transcription_unavailable')
    assert provider.uploaded == []
    assert Conversation.objects.get().status == Conversation.Status.AWAITING_UPLOAD


# --- the file -------------------------------------------------------------------------------

@pytest.mark.parametrize('fmt, extension', [
    ('m4a', 'm4a'), ('wav', 'wav'), ('webm', 'webm'), ('ogg', 'ogg'), ('aac', 'aac'),
])
def test_phone_and_browser_formats_are_accepted(fmt, extension, member, lead, provider):
    response = upload(member, form(lead, audio=SAMPLES[fmt], name=f'x.{fmt}'))

    assert response.status_code == 202, response.content
    assert provider.uploaded[0][0].endswith(f'.{extension}')


def test_the_real_length_wins_over_the_declared_one_where_it_can_be_read(member, lead):
    measured = upload(member, form(lead, audio=wav_bytes(3), name='n.wav', duration_seconds='60'))
    declared = upload(member, form(lead, audio=SAMPLES['webm'], name='n.webm', duration_seconds='60'))

    assert measured.json()['duration_seconds'] == 3.0
    assert declared.json()['duration_seconds'] == 60.0  # no cheap reader: the provider reports it later


LONG_RECORDINGS = {
    'long.m4a': lambda: m4a_bytes(130),
    'long-v1.m4a': lambda: m4a_bytes(130, version=1),
    'long.wav': lambda: wav_bytes(130),
}


@pytest.mark.parametrize('name', list(LONG_RECORDINGS))
def test_a_recording_measured_longer_than_120_s_is_refused(name, member, lead, provider):
    response = upload(member, form(lead, audio=LONG_RECORDINGS[name](), name=name, duration_seconds='60'))

    assert (response.status_code, response.json()['code']) == (400, 'too_long')
    assert provider.uploaded == [] and Conversation.objects.count() == 0


@pytest.mark.parametrize('audio', [
    b'\xff\xd8\xff\xe0' + bytes(100),  # a JPEG
    b'%PDF-1.7' + bytes(100),
    b'RIFF\x10\x00\x00\x00WAVEjunk',  # a damaged wav
], ids=['jpeg', 'pdf', 'damaged-wav'])
def test_a_file_that_is_not_supported_audio_is_refused(audio, member, lead, provider):
    response = upload(member, form(lead, audio=audio, name='note.m4a'))

    assert (response.status_code, response.json()['code']) == (400, 'invalid_audio')
    assert provider.uploaded == [] and Conversation.objects.count() == 0


AUDIO_CASES = {  # built in the test: a 5 MiB value in parametrize ends up in an environment variable
    'too_big': lambda: ('big.m4a', SAMPLES['m4a'] + bytes(5 * MIB)),
    'empty': lambda: ('empty.m4a', b''),
    'missing': lambda: None,
}


@pytest.mark.parametrize('overrides, field', [
    ({'audio': 'too_big'}, 'audio'),
    ({'audio': 'empty'}, 'audio'),
    ({'audio': 'missing'}, 'audio'),
    ({'duration_seconds': '121.5'}, 'duration_seconds'),
    ({'duration_seconds': '0'}, 'duration_seconds'),
    ({'duration_seconds': None}, 'duration_seconds'),
    ({'recorded_at': None}, 'recorded_at'),
    ({'client_uuid': 'not-a-uuid'}, 'client_uuid'),
    ({'client_uuid': None}, 'client_uuid'),
])
def test_upload_limits(overrides, field, member, lead, provider):
    if 'audio' in overrides:
        overrides = {'audio': AUDIO_CASES[overrides['audio']]()}
    data = {key: value for key, value in {**form(lead), **overrides}.items() if value is not None}

    response = upload(member, data)

    assert response.status_code == 400
    assert field in response.json()
    assert provider.uploaded == [] and Conversation.objects.count() == 0


def test_the_largest_and_longest_note_is_accepted(member, lead):
    audio = m4a_bytes(121, padding=5 * MIB - len(m4a_bytes(121, padding=0)))
    assert len(audio) == 5 * MIB

    assert upload(member, form(lead, audio=audio, duration_seconds='121')).status_code == 202


def test_a_recording_from_the_future_is_refused(member, lead):
    response = upload(member, form(lead, recorded_at=(timezone.now() + timedelta(hours=1)).isoformat()))
    assert (response.status_code, response.json()) == (400, {'recorded_at': ['recorded_at is in the future.']})


def test_a_large_upload_spooled_to_disk_is_deleted_after_the_request(settings, member, lead, monkeypatch):
    settings.FILE_UPLOAD_MAX_MEMORY_SIZE = 100  # force a temp file
    paths = []
    original_close = TemporaryUploadedFile.close

    def close(self):
        paths.append(self.temporary_file_path())
        return original_close(self)

    monkeypatch.setattr(TemporaryUploadedFile, 'close', close)

    assert upload(member, form(lead)).status_code == 202
    assert paths and not any(os.path.exists(path) for path in paths)


# --- who and for which lead -----------------------------------------------------------------

@pytest.mark.parametrize('case', ['other_lead', 'other_user', 'a_conversation'])
def test_a_client_uuid_used_elsewhere_is_a_conflict(case, member, lead, make_lead, make_member, provider):
    data = form(lead)
    upload(member, data)
    note = Conversation.objects.get(client_uuid=data['client_uuid'])
    user = member.user
    if case == 'other_lead':
        data['lead_id'] = str(make_lead(member.workspace, member.event).id)
    elif case == 'other_user':
        colleague = make_member()
        WorkspaceMembership.objects.filter(user=colleague.user).update(workspace=member.workspace)
        user = colleague.user
    else:
        Conversation.objects.filter(id=note.id).update(mode=Conversation.Mode.CONVERSATION)

    response = upload(member, data, user=user)

    assert (response.status_code, response.json()['code']) == (409, 'client_uuid_conflict')
    assert len(provider.uploaded) == 1


@pytest.mark.parametrize('case', ['missing', 'other_workspace', 'unknown'])
def test_a_voice_note_needs_a_lead_in_this_workspace(case, member, make_member, make_lead, provider):
    lead_id = {
        'missing': None,
        'other_workspace': lambda: str(make_lead(make_member().workspace, member.event).id),
        'unknown': lambda: str(uuid.uuid4()),
    }[case]
    data = form(make_lead(member.workspace, member.event), lead_id=lead_id() if lead_id else None)
    if case == 'missing':
        data.pop('lead_id', None)

    response = upload(member, data)

    assert response.status_code == 400 and 'lead_id' in response.json()
    assert provider.uploaded == [] and Conversation.objects.count() == 0


def test_the_note_takes_the_leads_event_or_none(member, make_lead):
    without_event = make_lead(member.workspace, None)

    response = upload(member, form(without_event))

    note = Conversation.objects.get(id=response.json()['conversation_id'])
    assert (note.workspace_id, note.event_id) == (member.workspace.id, None)


@pytest.mark.parametrize('sent, stored', [('Asia/Kolkata', 'Asia/Kolkata'), (None, ''), ('', '')])
def test_the_phones_timezone_is_stored(member, lead, provider, sent, stored):
    response = upload(member, form(lead, timezone=sent))

    assert response.status_code == 202, response.content
    assert Conversation.objects.get(id=response.json()['conversation_id']).timezone == stored


def test_an_unknown_timezone_is_refused(member, lead, provider):
    response = upload(member, form(lead, timezone='Mars/Phobos'))

    assert response.status_code == 400
    assert 'timezone' in response.json()
    assert provider.uploaded == []


@pytest.mark.parametrize('case', ['viewer', 'outsider', 'individual_plan', 'workspace_being_deleted', 'unknown'])
def test_uploading_follows_the_recording_permission_and_team_plan(case, member, lead, make_member, provider):
    user, workspace_id = member.user, member.workspace.id
    if case == 'viewer':
        viewer = make_member(role='viewer')
        WorkspaceMembership.objects.filter(user=viewer.user).update(workspace=member.workspace)
        user = viewer.user
    elif case == 'outsider':
        user = make_member().user
    elif case == 'individual_plan':
        member.workspace.metadata = {'plan_segment': 'individual'}
        member.workspace.save(update_fields=['metadata'])
    elif case == 'workspace_being_deleted':
        member.workspace.deletion_scheduled_at = timezone.now()
        member.workspace.save(update_fields=['deletion_scheduled_at'])
    else:
        workspace_id = uuid.uuid4()

    response = upload(member, form(lead), user=user, workspace_id=workspace_id)

    assert response.status_code == 403
    if case == 'individual_plan':
        assert response.json()['detail'] == 'Voice recording is available on team plans only.'
    assert provider.uploaded == [] and Conversation.objects.count() == 0


def test_the_conversation_apis_show_notes_but_hide_ones_not_accepted_yet(member, lead, provider, settings):
    accepted = form(lead)
    upload(member, accepted)
    settings.SONIOX_API_KEY = ''
    upload(member, form(lead))  # 503: stays awaiting_upload
    base = f'/api/v1/{member.workspace.id}/conversations/'

    rows = client_for(member.user).get(base).json()['results']

    assert [(row['mode'], row['client_uuid']) for row in rows] == [('note', accepted['client_uuid'])]
    detail = client_for(member.user).get(f'{base}{rows[0]["id"]}/').json()
    assert (detail['mode'], detail['status'], detail['lead']) == ('note', 'processing', str(lead.id))
    assert 'audio_s3_key' not in detail


def test_the_s3_flow_is_gone(settings):
    from django.urls import Resolver404, resolve

    ws, ev, note = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    for path in (f'/api/v1/{ws}/events/{ev}/voice-notes/presign/',
                 f'/api/v1/{ws}/events/{ev}/voice-notes/{note}/complete/'):
        with pytest.raises(Resolver404):
            resolve(path)
    assert not hasattr(settings, 'VOICE_NOTES_S3_BUCKET')
    assert not hasattr(tasks, 'process_voice_note')
    assert 'audio_s3_key' not in {field.name for field in Conversation._meta.get_fields()}


# --- processing (the usual pass, on Soniox's job) -------------------------------------

NOTE_REPLY = {
    'summary': 'Priya from Acme Expos wants badge printing for 20 shows.\nAsked for a demo next week.',
    'key_points': ['20 shows a year'],
    'action_items': ['Send pricing deck'],
    'contact_details': {
        'name': 'Priya Nair', 'company': 'Acme Expos', 'email': 'priya at acmeexpos dot com', 'phone': None,
        'role': 'Operations Head', 'said_by': None,
    },
    'interest_level': {'level': 'hot', 'reason': 'Wants a demo'},
    'products_or_topics': ['badges'],
}

TEXT = 'Met Priya Nair, operations head at Acme Expos. Her email is priya at acmeexpos dot com. Hot lead.'
# What stt.fetch() returns for a completed note (Soniox gives a note no speaker labels).
COMPLETED = {
    'status': 'completed', 'file_id': 'file-x', 'language_code': 'en', 'audio_duration': 47.2, 'speaker_names': {},
    'segments': [{'order': 0, 'speaker_label': '', 'speaker': '', 'text': TEXT, 'start_ms': 0, 'end_ms': 47000,
                  'words': []}],
}


@pytest.fixture
def bare_lead(member):
    person = Person.objects.create(full_name='Priya')
    return Lead.objects.create(workspace=member.workspace, event=member.event, person=person, first_name='Priya')


@pytest.fixture
def note(member, bare_lead):
    """A note the upload accepted (its job is with Soniox)."""
    return Conversation.objects.create(
        mode=Conversation.Mode.NOTE, client_uuid=uuid.uuid4(), event=member.event, lead=bare_lead,
        created_by=member.user, status=Conversation.Status.PROCESSING, duration_seconds=45,
        stt_transcript_id='tr-note',
    )


@pytest.fixture
def fetched(monkeypatch):
    """stt.fetch(): `result` is what Soniox's finished job comes back as."""
    state = {'result': dict(COMPLETED)}
    monkeypatch.setattr(stt, 'fetch', lambda transcript_id: state['result'])
    return state


@pytest.fixture
def llm(monkeypatch):
    state = {'reply': dict(NOTE_REPLY), 'calls': []}

    def llm_json_chat(*, system, user):
        state['calls'].append({'system': system, 'user': user})
        return state['reply']

    monkeypatch.setattr(analysis, 'llm_json_chat', llm_json_chat)
    return state


def process(note):
    tasks.reprocess_conversation.apply(args=[str(note.id)], kwargs={'transcript_id': 'tr-note', 'file_id': 'file-x'})
    note.refresh_from_db()
    return note


def test_a_note_is_analysed_as_a_note(note, fetched, llm, provider):
    process(note)

    [call] = llm['calls']
    assert call['system'] == analysis.NOTE_SYSTEM_PROMPT
    assert "staff member's note about a lead, not a conversation" in call['system']
    assert call['user'] == f'Voice note:\n{TEXT}'
    assert note.status == Conversation.Status.READY
    assert note.error_message == ''
    assert note.duration_seconds == 47.2  # Soniox's measurement
    assert note.speaker_names == {}
    assert [(s.speaker, s.text) for s in note.segments.all()] == [('', TEXT)]
    assert note.analysis['summary'] == NOTE_REPLY['summary']
    assert provider.submitted == []  # the upload already submitted it
    assert provider.cleaned == [('tr-note', 'file-x')]  # Soniox's copy is deleted afterwards


def test_contact_details_from_a_note_fill_the_lead_without_a_speaker(note, bare_lead, fetched, llm):
    process(note)

    bare_lead.refresh_from_db()
    assert (bare_lead.company, bare_lead.email, bare_lead.job_title, bare_lead.event_interest_level) == (
        'Acme Expos', 'priya@acmeexpos.com', 'Operations Head', 'hot',
    )
    [activity] = LeadActivity.objects.filter(lead=bare_lead, action=ACTIVITY_ACTION)
    assert activity.details == (
        f'Recorded a voice note (note {str(note.id)[:8]}). AI summary: {NOTE_REPLY["summary"].splitlines()[0]} '
        'AI set interest level to Hot. AI added from voice note: company, email, job title. '
        'Check this email: it was taken from speech.'
    )
    assert LeadNote.objects.get(id=note.lead_note_id).body.splitlines()[0] == 'AI voice note summary'


def test_the_team_guard_still_applies_to_a_note(member, note, bare_lead, fetched, llm):
    llm['reply'] = dict(NOTE_REPLY, contact_details={**NOTE_REPLY['contact_details'], 'email': member.user.email})

    process(note)

    bare_lead.refresh_from_db()
    assert (bare_lead.company, bare_lead.email, bare_lead.job_title) == ('', None, '')
    [activity] = LeadActivity.objects.filter(lead=bare_lead, action=ACTIVITY_ACTION)
    assert activity.details.endswith("Not added: contact details (they matched a team member's own details).")


def test_a_note_with_no_speech_fails(note, fetched, llm):
    fetched['result'] = dict(COMPLETED, segments=[])

    process(note)

    assert note.status == Conversation.Status.FAILED
    assert note.error_message == 'No speech captured: nothing in the recording could be transcribed.'
    assert llm['calls'] == []


def test_a_failed_transcription_fails_the_note(note, fetched, llm):
    fetched['result'] = {'status': 'error', 'file_id': 'file-x', 'error': 'invalid_audio: Audio file is corrupt.'}

    process(note)

    assert note.status == Conversation.Status.FAILED
    assert note.error_message == (
        'Transcription failed: invalid_audio: Audio file is corrupt. '
        'No speech captured: nothing in the recording could be transcribed.'
    )


def test_a_lead_deleted_before_processing_leaves_a_ready_unlinked_note(note, bare_lead, fetched, llm):
    bare_lead.delete()

    process(note)

    assert note.status == Conversation.Status.READY
    assert note.lead_id is None
    assert note.lead_activity_id is None


def test_conversations_still_ask_for_speaker_labels(member, fetched, llm, provider):
    conversation = Conversation.objects.create(
        event=member.event, created_by=member.user, status=Conversation.Status.PROCESSING,
    )
    fetched['result'] = dict(COMPLETED, speaker_names={'1': 'Person 1'}, segments=[
        {'order': 0, 'speaker_label': '1', 'speaker': 'Person 1', 'text': 'Hello', 'start_ms': 0, 'end_ms': 500,
         'words': []},
    ])

    tasks.reprocess_conversation.apply(args=[str(conversation.id)], kwargs={'file_id': 'file-1'})

    [job] = provider.submitted
    assert (job['ref'], job['speaker_labels']) == ('file-1', True)
    assert llm['calls'][0]['system'] == analysis.SYSTEM_PROMPT