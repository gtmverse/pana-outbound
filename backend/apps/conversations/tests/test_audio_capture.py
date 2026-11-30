"""
48 kHz recordings from the web recorder, Soniox context, and the microphone noise-mode settings.

A scripted Soniox fake only (FakeSoniox): no network, no credits.
"""
import struct
import wave
from types import SimpleNamespace

import pytest
from asgiref.sync import async_to_sync
from channels.testing import WebsocketCommunicator

from apps.conversations import consumers
from apps.conversations.consumers import VoiceConsumer
from apps.conversations.models import Conversation
from apps.conversations.services import stt_context
# The tests folder has no __init__.py: pytest imports this module by its bare name.
from test_soniox_stream import FakeSoniox, tok  # noqa: E402

# Only the WebSocket tests need a database (transactional: the consumer saves from another thread).
ws_db = pytest.mark.django_db(transaction=True)

TIMEOUT = 10
SAMPLES_48K = 4800  # 100 ms at 48 kHz


def frame48(seq, value=1, samples=SAMPLES_48K):
    return struct.pack('>I', seq) + struct.pack(f'<{samples}h', *([value] * samples))


@pytest.fixture
def soniox(settings):
    settings.SONIOX_API_KEY = 'test-soniox-key'
    settings.SONIOX_LIVE_MODEL = 'stt-rt-v5'
    settings.SONIOX_LANGUAGE_HINTS = ['en', 'ta']
    settings.VOICE_MIC_NOISE_MODE = 'auto'
    settings.VOICE_MIC_NOISE_THRESHOLD_DBFS = -45.0


@pytest.fixture
def post_session(monkeypatch):
    calls = []
    monkeypatch.setattr(consumers, 'start_post_session', lambda cid, path: calls.append((str(cid), path)))
    return calls


async def _connect():
    communicator = WebsocketCommunicator(VoiceConsumer.as_asgi(), '/ws/voice/')
    connected, _ = await communicator.connect()
    assert connected
    return communicator


async def _read_until(communicator, kind):
    messages = []
    while True:
        message = await communicator.receive_json_from(timeout=TIMEOUT)
        messages.append(message)
        if message['kind'] == kind:
            return messages


def record(fake, monkeypatch, start, frames, stop=None, between=None):
    """One session against `fake`: start, frames, optional `between(communicator)`, stop. Returns (started, messages)."""
    async def scenario():
        if fake is not None:
            await fake.start(monkeypatch)
        try:
            communicator = await _connect()
            await communicator.send_json_to(start)
            started = await communicator.receive_json_from(timeout=TIMEOUT)
            assert started['kind'] == 'started', started
            for data in frames:
                await communicator.send_to(bytes_data=data)
            if between:
                await between(communicator)
            await communicator.send_json_to(stop or {'type': 'stop'})
            messages = await _read_until(communicator, 'stopped')
            await communicator.disconnect()
            await consumers.wait_for_finalizers()
            return started, messages
        finally:
            if fake is not None:
                await fake.stop()

    return async_to_sync(scenario)()


# --- 48 kHz end to end ------------------------------------------------------------------------

@ws_db
def test_a_48khz_recording_goes_to_soniox_at_48khz_with_context_and_is_saved_at_48khz(
        member, start_for, soniox, post_session, monkeypatch):
    member.user.name = 'Asha Raman'
    member.user.save(update_fields=['name'])
    fake = FakeSoniox(on_end=[{'tokens': [tok('Hello', start=0)]}])
    mic = {'ambient_dbfs': -52.34, 'noise_mode': 'auto', 'noise_suppression': False, 'context_sample_rate': 48000}

    started, messages = record(
        fake, monkeypatch, start_for(member, sample_rate=48000), [frame48(seq) for seq in range(10)],
        stop={'type': 'stop', 'mic': mic},
    )

    # Soniox is told the real rate and gets every byte unchanged.
    config = fake.configs[0]
    assert config['sample_rate'] == 48000 and config['audio_format'] == 'pcm_s16le'
    assert len(fake.audio) == 10 * SAMPLES_48K * 2
    # Context: what the conversation is and the names in it.
    assert config['context'] == {
        'general': [{'key': 'domain', 'value': 'Trade show / events'}, {'key': 'organization', 'value': 'Voice WS'}],
        'text': stt_context.BOOTH_TEXT,
        'terms': ['Asha Raman', 'Voice WS', 'Pana Outbound'],
    }
    # The page is told how to set up the microphone.
    assert started['mic'] == {'noise_mode': 'auto', 'threshold_dbfs': -45.0}

    stopped = messages[-1]
    assert stopped['frames'] == 10 and stopped['seconds'] == 1.0  # 1 s, not 3 s: seconds use the real rate
    conversation = Conversation.objects.get(id=started['conversation_id'])
    with wave.open(conversation.audio_path, 'rb') as wav:
        assert (wav.getframerate(), wav.getnchannels(), wav.getsampwidth(), wav.getnframes()) == (48000, 1, 2, 48000)
    assert conversation.duration_seconds == 1.0
    assert conversation.audio_settings == {
        'sample_rate': 48000, 'noise_mode_setting': 'auto', 'noise_threshold_dbfs': -45.0,
        'ambient_dbfs': -52.3, 'applied_noise_mode': 'auto', 'noise_suppression': False,
        'context_sample_rate': 48000,
    }
    assert post_session == [(started['conversation_id'], conversation.audio_path)]  # the 48 kHz WAV as is


@ws_db
def test_16khz_still_works_and_is_saved_at_16khz(member, start_for, soniox, post_session, monkeypatch):
    fake = FakeSoniox()
    pcm16k = struct.pack('>I', 0) + struct.pack('<1600h', *([1] * 1600))

    started, _ = record(fake, monkeypatch, start_for(member), [pcm16k])

    assert fake.configs[0]['sample_rate'] == 16000
    conversation = Conversation.objects.get(id=started['conversation_id'])
    with wave.open(conversation.audio_path, 'rb') as wav:
        assert wav.getframerate() == 16000
    assert conversation.audio_settings['sample_rate'] == 16000
    assert 'ambient_dbfs' not in conversation.audio_settings  # a stop without "mic" (the mobile app)


@ws_db
@pytest.mark.parametrize('rate', [44100, 8000, '48000', True])
def test_other_sample_rates_are_refused(member, start_for, rate):
    async def scenario():
        communicator = await _connect()
        await communicator.send_json_to(start_for(member, sample_rate=rate))
        error = await communicator.receive_json_from(timeout=TIMEOUT)
        closed = await communicator.receive_output(timeout=TIMEOUT)
        await communicator.disconnect()
        return error, closed

    error, closed = async_to_sync(scenario)()
    assert error['code'] == 'invalid_start' and 'sample_rate 16000 or 48000' in error['message']
    assert closed == {'type': 'websocket.close', 'code': consumers.CLOSE_INVALID_START}


@ws_db
def test_the_frame_size_limit_scales_with_the_rate(member, start_for, settings, post_session):
    settings.SONIOX_API_KEY = ''  # no transcription needed
    largest = struct.pack('>I', 0) + bytes(48000 - 4)  # 0.5 s at 48 kHz: allowed
    too_large = struct.pack('>I', 1) + bytes(48000 - 2)

    async def check(communicator):
        error = await communicator.receive_json_from(timeout=TIMEOUT)
        assert error['code'] == 'transcription_unavailable'  # no key; the next error is ours
        await communicator.send_to(bytes_data=too_large)
        error = await communicator.receive_json_from(timeout=TIMEOUT)
        assert error == {'type': 'update', 'kind': 'error', 'code': 'frame_too_large',
                         'message': 'Frames can be at most 48000 bytes; got 48002.'}

    started, messages = record(None, None, start_for(member, sample_rate=48000), [largest], between=check)
    assert messages[-1]['frames'] == 1
    assert consumers.max_frame_bytes(16000) == 16000 and consumers.max_frame_bytes(48000) == 48000


# --- microphone noise mode ----------------------------------------------------------------------

@ws_db
def test_started_carries_the_noise_mode_settings(member, start_for, soniox, settings, post_session, monkeypatch):
    settings.VOICE_MIC_NOISE_MODE = 'off'
    settings.VOICE_MIC_NOISE_THRESHOLD_DBFS = -50.0

    started, _ = record(FakeSoniox(), monkeypatch, start_for(member, sample_rate=48000), [frame48(0)])

    assert started['mic'] == {'noise_mode': 'off', 'threshold_dbfs': -50.0}
    conversation = Conversation.objects.get(id=started['conversation_id'])
    assert conversation.audio_settings['noise_mode_setting'] == 'off'
    assert conversation.audio_settings['noise_threshold_dbfs'] == -50.0


def test_the_mic_report_keeps_only_known_in_range_values():
    assert consumers.mic_report({
        'ambient_dbfs': -47.26, 'noise_mode': 'auto', 'noise_suppression': True, 'context_sample_rate': 44100,
        'extra': 'x',
    }) == {'ambient_dbfs': -47.3, 'applied_noise_mode': 'auto', 'noise_suppression': True, 'context_sample_rate': 44100}
    assert consumers.mic_report({
        'ambient_dbfs': 5, 'noise_mode': 'loud', 'noise_suppression': 'yes', 'context_sample_rate': True,
    }) == {}
    assert consumers.mic_report('nope') == {} and consumers.mic_report(None) == {}


# --- Soniox context -----------------------------------------------------------------------------

def _conversation(**kwargs):
    defaults = {
        'workspace': SimpleNamespace(name='Acme Expos'), 'lead_id': None, 'lead': None,
        'created_by': SimpleNamespace(name='Asha Raman'),
    }
    return SimpleNamespace(**{**defaults, **kwargs})


def test_context_names_the_recorder_the_workspace_the_product_and_the_lead():
    lead = SimpleNamespace(display_name='', first_name='Arun', last_name='Kumar', company='Chennai SaaS')
    context = stt_context.conversation_context(_conversation(lead_id=1, lead=lead))
    assert context == {
        'general': [{'key': 'domain', 'value': 'Trade show / events'}, {'key': 'organization', 'value': 'Acme Expos'}],
        'text': "Trade-show booth conversation between an exhibitor's staff member and a visitor about events, "
                "leads and follow-up",
        'terms': ['Asha Raman', 'Acme Expos', 'Pana Outbound', 'Arun Kumar', 'Chennai SaaS'],
    }


def test_context_drops_empty_and_repeated_names_and_describes_a_voice_note():
    lead = SimpleNamespace(display_name='acme expos', first_name='', last_name='', company=None)
    context = stt_context.conversation_context(
        _conversation(created_by=None, lead_id=1, lead=lead), note=True,
    )
    assert context['terms'] == ['Acme Expos', 'Pana Outbound']
    assert context['text'] == stt_context.NOTE_TEXT


@pytest.mark.django_db
def test_context_for_a_missing_conversation_is_none():
    assert stt_context.context_for('00000000-0000-0000-0000-000000000000') is None
