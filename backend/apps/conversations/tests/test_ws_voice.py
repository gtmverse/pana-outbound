"""Tests for the ws/voice/ contract: start / trigger (binary) / update / stop.

pytest-asyncio is not installed, so each async scenario runs via async_to_sync.
Every session here runs without a Soniox key (see conftest), so live transcription
is always reported unavailable right after "started".
"""
import asyncio
import struct
import uuid
import wave
from pathlib import Path

import pytest
from asgiref.sync import async_to_sync
from channels.testing import WebsocketCommunicator
from django.conf import settings

from apps.conversations import consumers
from apps.conversations.consumers import VoiceConsumer
from apps.conversations.models import Conversation
from apps.workspaces.models import WorkspaceMembership

pytestmark = pytest.mark.django_db(transaction=True)

FRAME_SAMPLES = 1600  # 100 ms at 16 kHz
TIMEOUT = 5  # the consumer talks to the database from a worker thread
NO_LIVE_TRANSCRIPTION = {
    'type': 'update', 'kind': 'error', 'code': 'transcription_unavailable',
    'message': 'Live transcription is not configured.',
}


def pcm(value, samples=FRAME_SAMPLES):
    return struct.pack(f'<{samples}h', *([value] * samples))


def frame(seq, value=None):
    """Sequence header + PCM16 where every sample is `value` (defaults to seq), so order is checkable."""
    return struct.pack('>I', seq) + pcm(seq if value is None else value)


def read_wav(path):
    with wave.open(str(path), 'rb') as wav:
        params = (wav.getnchannels(), wav.getsampwidth(), wav.getframerate())
        return params, wav.getnframes(), wav.readframes(wav.getnframes())


async def open_socket(application=None, path='/ws/voice/', subprotocols=None):
    communicator = WebsocketCommunicator(application or VoiceConsumer.as_asgi(), path, subprotocols=subprotocols)
    connected, _ = await communicator.connect()
    assert connected
    return communicator


async def start_session(start_message, application=None):
    communicator = await open_socket(application)
    await communicator.send_json_to(start_message)
    started = await communicator.receive_json_from(timeout=TIMEOUT)
    assert started['kind'] == 'started', started
    assert await communicator.receive_json_from(timeout=TIMEOUT) == NO_LIVE_TRANSCRIPTION
    return communicator, started


async def stop_and_read(communicator):
    """Send stop; return every update up to and including "stopped", then the close message."""
    await communicator.send_json_to({'type': 'stop'})
    updates = []
    while not updates or updates[-1]['kind'] != 'stopped':
        updates.append(await communicator.receive_json_from(timeout=TIMEOUT))
    return updates, await communicator.receive_output(timeout=TIMEOUT)


async def rejected(communicator):
    """The error update and close message that end a refused connection."""
    error = await communicator.receive_json_from(timeout=TIMEOUT)
    closed = await communicator.receive_output(timeout=TIMEOUT)
    return error, closed


async def hang_up(communicator):
    await communicator.disconnect()
    await consumers.wait_for_finalizers()


# --- start ---------------------------------------------------------------------------

def test_start_replies_started_and_records_consent(member, start_for, settings):
    async def scenario():
        communicator, started = await start_session(start_for(member))
        await hang_up(communicator)
        return started

    started = async_to_sync(scenario)()
    conversation = Conversation.objects.get(id=started['conversation_id'])
    assert started == {'type': 'update', 'kind': 'started', 'conversation_id': str(conversation.id),
                       'mic': {'noise_mode': settings.VOICE_MIC_NOISE_MODE,
                               'threshold_dbfs': settings.VOICE_MIC_NOISE_THRESHOLD_DBFS}}
    assert conversation.event_id == member.event.id
    assert conversation.created_by_id == member.user.id
    assert conversation.consent_confirmed_by_id == member.user.id
    assert conversation.consent_confirmed_at is not None
    assert conversation.lead_id is None


def test_start_links_lead(member, make_lead, start_for):
    lead = make_lead(member.workspace, member.event)

    async def scenario():
        communicator, started = await start_session(start_for(member, lead_id=str(lead.id)))
        await hang_up(communicator)
        return started

    started = async_to_sync(scenario)()
    assert Conversation.objects.get(id=started['conversation_id']).lead_id == lead.id


def start_and_hang_up(message):
    async def scenario():
        communicator, started = await start_session(message)
        await hang_up(communicator)
        return started

    return Conversation.objects.get(id=async_to_sync(scenario)()['conversation_id'])


def test_start_with_only_a_workspace_records_without_event_or_lead(member, start_for):
    conversation = start_and_hang_up(start_for(member, event_id=None, workspace_id=str(member.workspace.id)))
    assert (conversation.workspace_id, conversation.event_id, conversation.lead_id) == (member.workspace.id, None, None)
    assert conversation.consent_confirmed_by_id == member.user.id


@pytest.mark.parametrize('sent, stored', [
    ('Asia/Kolkata', 'Asia/Kolkata'),
    (None, ''),  # optional
    ('Mars/Phobos', ''),  # unknown: ignored, the recording still starts
    (42, ''),
])
def test_start_stores_the_devices_timezone(member, start_for, sent, stored):
    conversation = start_and_hang_up(start_for(member, timezone=sent))
    assert conversation.timezone == stored


def test_start_with_an_event_fills_the_workspace(member, start_for):
    conversation = start_and_hang_up(start_for(member))
    assert (conversation.workspace_id, conversation.event_id) == (member.workspace.id, member.event.id)


def test_start_with_matching_workspace_and_event(member, start_for):
    conversation = start_and_hang_up(start_for(member, workspace_id=str(member.workspace.id)))
    assert (conversation.workspace_id, conversation.event_id) == (member.workspace.id, member.event.id)


def test_start_with_a_lead_and_no_event_takes_the_leads_event(member, make_lead, start_for):
    lead = make_lead(member.workspace, member.event)
    conversation = start_and_hang_up(
        start_for(member, event_id=None, workspace_id=str(member.workspace.id), lead_id=str(lead.id)),
    )
    assert (conversation.lead_id, conversation.event_id) == (lead.id, member.event.id)


def test_start_with_an_event_from_another_workspace_than_workspace_id_is_invalid(member, make_member, start_for):
    other = make_member()

    async def scenario():
        communicator = await open_socket()
        await communicator.send_json_to(start_for(member, workspace_id=str(other.workspace.id)))
        result = await rejected(communicator)
        await hang_up(communicator)
        return result

    error, closed = async_to_sync(scenario)()
    assert error['code'] == 'invalid_start'
    assert closed == {'type': 'websocket.close', 'code': consumers.CLOSE_INVALID_START}
    assert Conversation.objects.count() == 0


@pytest.mark.parametrize('overrides, code', [
    ({'consent': None}, 'consent_required'),
    ({'consent': False}, 'consent_required'),
    ({'consent': 'yes'}, 'consent_required'),
    ({'consent': 1}, 'consent_required'),
    ({'event_id': None}, 'invalid_start'),  # neither workspace_id nor event_id
    ({'event_id': 42}, 'invalid_start'),
    ({'workspace_id': 'not-a-uuid'}, 'invalid_start'),
    ({'event_id': None, 'workspace_id': 42}, 'invalid_start'),
    ({'lead_id': 'not-a-uuid'}, 'invalid_start'),
    ({'sample_rate': 44100}, 'invalid_start'),  # 16000 and 48000 only (test_audio_capture.py)
    ({'sample_rate': '16000'}, 'invalid_start'),
    ({'encoding': 'opus'}, 'invalid_start'),
    ({'channels': 2}, 'invalid_start'),
    ({'encoding': None}, 'invalid_start'),
])
def test_bad_start_is_rejected_and_closed(member, start_for, overrides, code):
    async def scenario():
        communicator = await open_socket()
        await communicator.send_json_to(start_for(member, **overrides))
        result = await rejected(communicator)
        await hang_up(communicator)
        return result

    error, closed = async_to_sync(scenario)()
    assert error['type'] == 'update' and error['kind'] == 'error'
    assert error['code'] == code and error['message']
    assert closed == {'type': 'websocket.close', 'code': consumers.CLOSE_INVALID_START}
    assert Conversation.objects.count() == 0


@pytest.mark.parametrize('case', ['missing', 'garbage', 'only_in_url', 'only_in_subprotocol'])
def test_token_must_be_inside_start(member, start_for, case):
    """Only the token in "start" logs in; a token in the URL or a header is ignored."""
    from project.asgi import application

    async def scenario():
        if case == 'only_in_url':
            communicator = await open_socket(application, path=f'/ws/voice/?token={member.token}')
        elif case == 'only_in_subprotocol':
            communicator = await open_socket(application, subprotocols=[f'access_token.{member.token}'])
        else:
            communicator = await open_socket()
        # Only "garbage" puts anything in start's token; every other case leaves it out.
        await communicator.send_json_to(start_for(member, token='not-a-jwt' if case == 'garbage' else None))
        result = await rejected(communicator)
        await hang_up(communicator)
        return result

    error, closed = async_to_sync(scenario)()
    assert error['code'] == 'unauthenticated'
    assert closed == {'type': 'websocket.close', 'code': consumers.CLOSE_UNAUTHENTICATED}
    assert Conversation.objects.count() == 0


@pytest.mark.parametrize('case', [
    'other_workspace_event', 'viewer_role', 'unknown_event', 'foreign_lead',
    'other_workspace', 'unknown_workspace', 'foreign_lead_without_event',
])
def test_start_without_access_is_forbidden(case, member, make_member, make_lead, start_for):
    other = make_member()
    who, overrides = member, {}
    no_event = {'event_id': None, 'workspace_id': str(member.workspace.id)}
    if case == 'other_workspace_event':
        overrides = {'event_id': str(other.event.id)}
    elif case == 'other_workspace':
        overrides = {'event_id': None, 'workspace_id': str(other.workspace.id)}
    elif case == 'unknown_workspace':
        overrides = {'event_id': None, 'workspace_id': str(uuid.uuid4())}
    elif case == 'foreign_lead_without_event':
        overrides = {**no_event, 'lead_id': str(make_lead(other.workspace, other.event).id)}
    elif case == 'viewer_role':
        viewer = make_member(role='viewer')
        WorkspaceMembership.objects.filter(user=viewer.user).update(workspace=member.workspace)
        who, overrides = viewer, {'event_id': str(member.event.id)}
    elif case == 'unknown_event':
        overrides = {'event_id': str(uuid.uuid4())}
    elif case == 'foreign_lead':
        overrides = {'lead_id': str(make_lead(other.workspace, other.event).id)}

    async def scenario():
        communicator = await open_socket()
        await communicator.send_json_to(start_for(who, **overrides))
        result = await rejected(communicator)
        await hang_up(communicator)
        return result

    error, closed = async_to_sync(scenario)()
    assert error['code'] == 'forbidden'
    assert closed == {'type': 'websocket.close', 'code': consumers.CLOSE_FORBIDDEN}
    assert Conversation.objects.count() == 0


def test_start_individual_plan_allowed(member, start_for):
    member.workspace.metadata = {'plan_segment': 'individual'}
    member.workspace.save(update_fields=['metadata'])

    async def scenario():
        communicator = await open_socket()
        await communicator.send_json_to(start_for(member))
        started = await communicator.receive_json_from(timeout=TIMEOUT)
        assert started['kind'] == 'started'
        await hang_up(communicator)

    async_to_sync(scenario)()
    assert Conversation.objects.count() == 1


def test_no_start_within_timeout_closes(monkeypatch):
    assert consumers.START_TIMEOUT_SECONDS == 5
    monkeypatch.setattr(consumers, 'START_TIMEOUT_SECONDS', 0.2)

    async def scenario():
        communicator = await open_socket()
        result = await rejected(communicator)
        await hang_up(communicator)
        return result

    error, closed = async_to_sync(scenario)()
    assert error['code'] == 'start_timeout'
    assert closed == {'type': 'websocket.close', 'code': consumers.CLOSE_START_TIMEOUT}


def test_start_in_time_cancels_the_timeout(member, start_for, monkeypatch):
    monkeypatch.setattr(consumers, 'START_TIMEOUT_SECONDS', 0.3)

    async def scenario():
        communicator, _ = await start_session(start_for(member))
        await asyncio.sleep(0.6)  # well past the timeout: the session must still be open
        await communicator.send_to(bytes_data=frame(0))
        updates, closed = await stop_and_read(communicator)
        await hang_up(communicator)
        return updates

    assert async_to_sync(scenario)()[-1]['frames'] == 1


def test_messages_before_start_are_not_started_and_keep_the_connection(member, start_for):
    async def scenario():
        communicator = await open_socket()
        await communicator.send_to(bytes_data=frame(0))
        audio_error = await communicator.receive_json_from(timeout=TIMEOUT)
        await communicator.send_json_to({'type': 'stop'})
        stop_error = await communicator.receive_json_from(timeout=TIMEOUT)
        await communicator.send_json_to({'type': 'hello'})
        unknown_error = await communicator.receive_json_from(timeout=TIMEOUT)
        await communicator.send_json_to(start_for(member))
        started = await communicator.receive_json_from(timeout=TIMEOUT)
        await hang_up(communicator)
        return audio_error, stop_error, unknown_error, started

    audio_error, stop_error, unknown_error, started = async_to_sync(scenario)()
    assert (audio_error['code'], stop_error['code'], unknown_error['code']) == (
        'not_started', 'not_started', 'unknown_type')
    assert started['kind'] == 'started'


def test_second_start_is_already_started(member, start_for):
    async def scenario():
        communicator, _ = await start_session(start_for(member))
        await communicator.send_json_to(start_for(member))
        error = await communicator.receive_json_from(timeout=TIMEOUT)
        updates, _ = await stop_and_read(communicator)
        await hang_up(communicator)
        return error, updates

    error, updates = async_to_sync(scenario)()
    assert error['code'] == 'already_started'
    assert updates[-1]['kind'] == 'stopped'
    assert Conversation.objects.count() == 1


def test_unknown_type_keeps_the_connection_open(member, start_for):
    async def scenario():
        communicator, _ = await start_session(start_for(member))
        await communicator.send_json_to({'type': 'hello'})
        first = await communicator.receive_json_from(timeout=TIMEOUT)
        await communicator.send_to(text_data='not json')
        second = await communicator.receive_json_from(timeout=TIMEOUT)
        await communicator.send_to(bytes_data=frame(0))
        updates, _ = await stop_and_read(communicator)
        await hang_up(communicator)
        return first, second, updates

    first, second, updates = async_to_sync(scenario)()
    assert first['code'] == 'unknown_type' and second['code'] == 'unknown_type'
    assert updates == [updates[-1]] and updates[-1]['frames'] == 1


# --- trigger (binary audio) ------------------------------------------------------------

def test_frame_too_large_is_dropped(member, start_for):
    largest = struct.pack('>I', 0) + bytes(consumers.MAX_FRAME_BYTES - 4)  # exactly 16,000 bytes: allowed
    too_large = struct.pack('>I', 1) + bytes(consumers.MAX_FRAME_BYTES - 2)  # 16,002 bytes

    async def scenario():
        communicator, _ = await start_session(start_for(member))
        await communicator.send_to(bytes_data=largest)
        await communicator.send_to(bytes_data=too_large)
        error = await communicator.receive_json_from(timeout=TIMEOUT)
        updates, _ = await stop_and_read(communicator)
        await hang_up(communicator)
        return error, updates

    error, updates = async_to_sync(scenario)()
    assert error['code'] == 'frame_too_large'
    assert updates[-1]['frames'] == 1
    assert updates[-1]['seconds'] == 0.5  # the 15,996-byte frame, i.e. 7,998 samples


@pytest.mark.parametrize('data', [b'\x00\x01\x02', struct.pack('>I', 0) + b'\x01\x02\x03'])
def test_malformed_frame_is_invalid_frame(member, start_for, data):
    async def scenario():
        communicator, _ = await start_session(start_for(member))
        await communicator.send_to(bytes_data=data)
        error = await communicator.receive_json_from(timeout=TIMEOUT)
        updates, _ = await stop_and_read(communicator)
        await hang_up(communicator)
        return error, updates

    error, updates = async_to_sync(scenario)()
    assert error['code'] == 'invalid_frame'
    assert updates[-1]['frames'] == 0


def test_duplicate_frames_are_ignored(member, start_for, recordings_dir):
    async def scenario():
        communicator, started = await start_session(start_for(member))
        # The duplicate carries different audio so we can prove the first copy is kept.
        for seq, value in [(0, None), (1, None), (2, None), (2, 999), (3, None)]:
            await communicator.send_to(bytes_data=frame(seq, value))
        updates, _ = await stop_and_read(communicator)
        await hang_up(communicator)
        return started['conversation_id'], updates

    conversation_id, updates = async_to_sync(scenario)()
    assert updates == [updates[-1]]  # no gap, no error for a duplicate
    assert updates[-1]['frames'] == 4
    _, _, audio = read_wav(recordings_dir / f'{conversation_id}.wav')
    assert audio == b''.join(pcm(seq) for seq in range(4))


def test_gap_is_reported_once_and_the_frame_is_kept(member, start_for, recordings_dir):
    async def scenario():
        communicator, started = await start_session(start_for(member))
        for seq in [0, 1, 4, 5, 6]:
            await communicator.send_to(bytes_data=frame(seq))
        updates, _ = await stop_and_read(communicator)
        await hang_up(communicator)
        return started['conversation_id'], updates

    conversation_id, updates = async_to_sync(scenario)()
    assert updates[:-1] == [{'type': 'update', 'kind': 'gap', 'expected': 2}]
    assert updates[-1]['frames'] == 5
    _, _, audio = read_wav(recordings_dir / f'{conversation_id}.wav')
    assert audio == b''.join(pcm(seq) for seq in [0, 1, 4, 5, 6])


def test_late_frames_fill_the_gap_in_sequence_order(member, start_for, recordings_dir):
    async def scenario():
        communicator, started = await start_session(start_for(member))
        for seq in [0, 1, 4, 2, 3, 5]:
            await communicator.send_to(bytes_data=frame(seq))
        updates, _ = await stop_and_read(communicator)
        await hang_up(communicator)
        return started['conversation_id'], updates

    conversation_id, updates = async_to_sync(scenario)()
    assert updates[:-1] == [{'type': 'update', 'kind': 'gap', 'expected': 2}]  # late frames: no new gap
    assert updates[-1]['frames'] == 6
    _, _, audio = read_wav(recordings_dir / f'{conversation_id}.wav')
    assert audio == b''.join(pcm(seq) for seq in range(6))  # in place, not appended at the end


def test_progress_is_sent_every_interval(member, start_for, monkeypatch):
    monkeypatch.setattr(consumers, 'PROGRESS_INTERVAL_SECONDS', 0.1)

    async def scenario():
        communicator, _ = await start_session(start_for(member))
        empty = await communicator.receive_json_from(timeout=TIMEOUT)
        for seq in range(5):
            await communicator.send_to(bytes_data=frame(seq))
        progress = []
        loop = asyncio.get_running_loop()
        deadline = loop.time() + 0.55
        while loop.time() < deadline:
            progress.append(await communicator.receive_json_from(timeout=TIMEOUT))
        await hang_up(communicator)
        return empty, progress

    empty, progress = async_to_sync(scenario)()
    assert empty == {'type': 'update', 'kind': 'progress', 'frames': 0, 'seconds': 0.0, 'last_seq': None}
    assert all(p['kind'] == 'progress' for p in progress)
    assert len(progress) >= 3  # roughly one per interval
    assert progress[-1] == {'type': 'update', 'kind': 'progress', 'frames': 5, 'seconds': 0.5, 'last_seq': 4}


# --- stop / disconnect -----------------------------------------------------------------

def test_stop_saves_wav_and_reports_the_file(member, start_for, recordings_dir):
    async def scenario():
        communicator, started = await start_session(start_for(member))
        for seq in range(25):
            await communicator.send_to(bytes_data=frame(seq))
        updates, closed = await stop_and_read(communicator)
        await hang_up(communicator)
        return started['conversation_id'], updates, closed

    conversation_id, updates, closed = async_to_sync(scenario)()
    wav_path = recordings_dir / f'{conversation_id}.wav'
    assert updates == [{
        'type': 'update', 'kind': 'stopped', 'conversation_id': conversation_id,
        'frames': 25, 'seconds': 2.5, 'file': str(wav_path),
    }]
    assert closed['type'] == 'websocket.close'

    params, nframes, audio = read_wav(wav_path)
    assert params == (1, 2, 16000)
    assert nframes / 16000 == 2.5
    assert audio == b''.join(pcm(seq) for seq in range(25))

    conversation = Conversation.objects.get(id=conversation_id)
    assert conversation.duration_seconds == 2.5
    assert conversation.audio_path == str(wav_path)
    assert conversation.ended_at is not None
    assert conversation.status == Conversation.Status.FAILED  # no Soniox key in tests


def test_disconnect_without_stop_still_saves(member, start_for, recordings_dir):
    async def scenario():
        communicator, started = await start_session(start_for(member))
        for seq in range(5):
            await communicator.send_to(bytes_data=frame(seq))
        await hang_up(communicator)
        return started['conversation_id']

    conversation_id = async_to_sync(scenario)()
    params, nframes, _ = read_wav(recordings_dir / f'{conversation_id}.wav')
    assert params == (1, 2, 16000)
    assert nframes == 5 * FRAME_SAMPLES
    conversation = Conversation.objects.get(id=conversation_id)
    assert conversation.duration_seconds == 0.5
    assert conversation.ended_at is not None


def test_stopped_file_is_relative_to_the_backend_folder():
    path = Path(settings.BASE_DIR) / 'tmp_recordings' / 'abc.wav'
    assert consumers.display_path(path) == 'tmp_recordings/abc.wav'


# --- routing -----------------------------------------------------------------------

def test_voice_route_through_project_asgi(member, start_for):
    from project.asgi import application

    async def scenario():
        communicator, started = await start_session(start_for(member), application)
        await hang_up(communicator)
        return started

    assert async_to_sync(scenario)()['kind'] == 'started'


def test_notifications_route_still_rejects_anonymous():
    from project.asgi import application

    async def scenario():
        communicator = WebsocketCommunicator(application, '/ws/notifications/')
        result = await communicator.connect()
        await communicator.disconnect()
        return result

    assert async_to_sync(scenario)() == (False, 4001)


def test_find_missing_reports_gaps():
    assert consumers.find_missing([]) == (0, [])
    assert consumers.find_missing([0, 1, 2]) == (0, [])
    assert consumers.find_missing([0, 3, 5]) == (3, [1, 2, 4])
    assert consumers.find_missing([2]) == (2, [0, 1])
    count, first = consumers.find_missing([10_000], limit=5)
    assert (count, first) == (10_000, [0, 1, 2, 3, 4])


def test_the_voice_socket_never_listens_on_the_channel_layer():
    # A Redis channel-layer read timeout used to crash recordings 5 s in (before they were saved).
    from channels.layers import get_channel_layer

    assert get_channel_layer(VoiceConsumer.channel_layer_alias) is None
