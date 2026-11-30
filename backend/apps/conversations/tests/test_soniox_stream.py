"""Live transcription over ws/voice/ with Soniox, against a scripted fake of Soniox's real-time WebSocket.

No network and no credits: FakeSoniox stands in for wss://stt-rt.soniox.com/transcribe-websocket.
"""
import json
import struct
import wave

import pytest
from aiohttp import WSMsgType, web
from aiohttp.test_utils import TestServer
from asgiref.sync import async_to_sync
from channels.testing import WebsocketCommunicator

from apps.conversations import consumers, tasks
from apps.conversations.api.serializers import ConversationDetailSerializer
from apps.conversations.consumers import VoiceConsumer
from apps.conversations.models import Conversation
from apps.conversations.services import sessions, soniox_stream, stt_context
from apps.conversations.services.soniox_stream import SonioxStream, StreamingError

pytestmark = pytest.mark.django_db(transaction=True)

TIMEOUT = 10
FRAME_SAMPLES = 1600  # 100 ms of 16 kHz PCM16
FRAME_BYTES = FRAME_SAMPLES * 2


def frame(seq, value=1):  # not 0: an all-zero recording is a silent microphone (no post-session pass)
    return struct.pack('>I', seq) + struct.pack(f'<{FRAME_SAMPLES}h', *([value] * FRAME_SAMPLES))


def tok(text, speaker='1', final=True, start=0):
    return {'text': text, 'speaker': speaker, 'is_final': final, 'start_ms': start, 'end_ms': start + 200,
            'confidence': 0.9, 'language': 'en'}


class FakeSoniox:
    """Scripted stand-in for Soniox's real-time WebSocket."""

    def __init__(self, script=(), on_end=(), refuse=False, error_after=None):
        self.script = list(script)  # [(audio bytes received before sending, response)]
        self.on_end = list(on_end)
        self.refuse = refuse
        self.error_after = error_after
        self.headers = []
        self.configs = []
        self.text_messages = []
        self.audio = bytearray()
        self.ended = False

    async def handle(self, request):
        self.headers.append(request.headers.get('Authorization'))
        if self.refuse:
            return web.Response(status=401, text='unauthenticated')
        ws = web.WebSocketResponse()
        await ws.prepare(request)
        async for msg in ws:
            if msg.type == WSMsgType.TEXT and not self.configs:
                self.configs.append(json.loads(msg.data))
            elif msg.type == WSMsgType.TEXT and msg.data == '':
                self.ended = True
                for _, response in self.script:
                    await ws.send_json(response)
                for response in self.on_end:
                    await ws.send_json(response)
                await ws.send_json({'tokens': [], 'final_audio_proc_ms': len(self.audio) // 32,
                                    'total_audio_proc_ms': len(self.audio) // 32, 'finished': True})
                await ws.close()
                break
            elif msg.type == WSMsgType.TEXT:
                self.text_messages.append(json.loads(msg.data))
            elif msg.type == WSMsgType.BINARY:
                self.audio += msg.data
                while self.script and self.script[0][0] <= len(self.audio):
                    await ws.send_json(self.script.pop(0)[1])
                if self.error_after and len(self.audio) >= self.error_after:
                    await ws.send_json({'error_code': 402, 'error_type': 'organization_balance_exhausted',
                                        'error_message': 'Balance exhausted.'})
                    await ws.close()
                    break
        return ws

    async def start(self, monkeypatch):
        app = web.Application()
        app.router.add_get('/transcribe-websocket', self.handle)
        self.server = TestServer(app, host='127.0.0.1')
        await self.server.start_server()
        url = str(self.server.make_url('/transcribe-websocket')).replace('http://', 'ws://')
        monkeypatch.setattr(soniox_stream, 'STREAMING_URL', url)

    async def stop(self):
        await self.server.close()


BOOTH_SCRIPT = [
    (FRAME_BYTES, {'tokens': [tok('Hel', final=False)]}),
    (FRAME_BYTES * 3, {'tokens': [tok('Hello', start=0), tok(' welcome', start=300), tok(' to', final=False, start=600)]}),
    (FRAME_BYTES * 5, {'tokens': [tok(' to', start=600), tok(' the', start=800), tok(' booth.', start=1000),
                                  tok(' Thanks', speaker='2', final=False, start=1500)]}),
]
BOOTH_ON_END = [{'tokens': [tok(' Thanks', speaker='2', start=1500), tok(' a', speaker='2', start=1700),
                            tok(' lot', speaker='2', start=1900), {'text': '<fin>', 'is_final': True}]}]


@pytest.fixture
def soniox(settings):
    settings.SONIOX_API_KEY = ' test-soniox-key '
    settings.SONIOX_LIVE_MODEL = 'stt-rt-v5'
    settings.SONIOX_LANGUAGE_HINTS = ['en', 'ta']


@pytest.fixture
def post_session(monkeypatch):
    calls = []
    monkeypatch.setattr(consumers, 'start_post_session', lambda cid, path: calls.append((str(cid), path)))
    return calls


async def start_session(start_message):
    communicator = WebsocketCommunicator(VoiceConsumer.as_asgi(), '/ws/voice/')
    connected, _ = await communicator.connect()
    assert connected
    await communicator.send_json_to(start_message)
    started = await communicator.receive_json_from(timeout=TIMEOUT)
    assert started['kind'] == 'started', started
    return communicator, started


async def read_until(communicator, kind):
    messages = []
    while True:
        message = await communicator.receive_json_from(timeout=TIMEOUT)
        assert message['type'] == 'update', message
        messages.append(message)
        if message['kind'] == kind:
            return messages


def test_booth_conversation_streams_contract_updates(member, start_for, soniox, post_session, monkeypatch):
    fake = FakeSoniox(BOOTH_SCRIPT, BOOTH_ON_END)

    async def scenario():
        await fake.start(monkeypatch)
        try:
            communicator, started = await start_session(start_for(member))
            for seq in range(6):
                await communicator.send_to(bytes_data=frame(seq))
            await communicator.receive_json_from(timeout=TIMEOUT)  # wait for the first update before stop
            await communicator.send_json_to({'type': 'stop'})
            messages = await read_until(communicator, 'stopped')
            await communicator.disconnect()
            await consumers.wait_for_finalizers()
            return started, messages
        finally:
            await fake.stop()

    started, messages = async_to_sync(scenario)()
    conversation_id = started['conversation_id']

    # The key only in the header; the config exactly as documented.
    assert fake.headers == ['Bearer test-soniox-key']
    assert fake.configs == [{
        'model': 'stt-rt-v5', 'audio_format': 'pcm_s16le', 'sample_rate': 16000, 'num_channels': 1,
        'enable_speaker_diarization': True, 'enable_language_identification': True,
        'language_hints': ['en', 'ta'], 'client_reference_id': conversation_id,
        'context': stt_context.context_for(conversation_id),  # its content: test_audio_capture.py
    }]
    assert fake.ended and len(fake.audio) == 6 * FRAME_BYTES  # every frame, unbuffered, then the end frame

    transcripts = [m for m in messages if m['kind'] == 'transcript']
    # Only contract kinds and fields; no revision with Soniox.
    assert {m['kind'] for m in messages} <= {'transcript', 'stopped', 'progress'}
    assert all(set(m) == {'type', 'kind', 'turn_order', 'speaker', 'text', 'final'} for m in transcripts)
    assert transcripts[-3:] == [
        {'type': 'update', 'kind': 'transcript', 'turn_order': 0, 'speaker': 'Person 1',
         'text': 'Hello welcome to the booth.', 'final': True},
        {'type': 'update', 'kind': 'transcript', 'turn_order': 1, 'speaker': 'Person 2',
         'text': 'Thanks a lot', 'final': False},
        {'type': 'update', 'kind': 'transcript', 'turn_order': 1, 'speaker': 'Person 2',
         'text': 'Thanks a lot', 'final': True},
    ]
    assert messages[-1]['kind'] == 'stopped' and messages[-1]['frames'] == 6

    conversation = Conversation.objects.get(id=conversation_id)
    assert conversation.status == Conversation.Status.PROCESSING
    assert conversation.speaker_names == {'1': 'Person 1', '2': 'Person 2'}
    assert [(s.order, s.speaker_label, s.speaker, s.text) for s in conversation.segments.order_by('order')] == [
        (0, '1', 'Person 1', 'Hello welcome to the booth.'),
        (1, '2', 'Person 2', 'Thanks a lot'),
    ]
    assert conversation.segments.get(order=0).words[0] == {
        'text': 'Hello', 'start': 0, 'end': 200, 'speaker': '1', 'confidence': 0.9,
    }
    assert post_session == [(conversation_id, conversation.audio_path)]


@pytest.mark.parametrize('fake_kwargs, expected', [
    ({'refuse': True}, 'Soniox refused the connection (HTTP 401)'),
    ({'error_after': FRAME_BYTES * 2}, 'Soniox 402 organization_balance_exhausted: Balance exhausted.'),
])
def test_soniox_failure_keeps_recording(member, start_for, soniox, post_session, monkeypatch, fake_kwargs, expected):
    fake = FakeSoniox(**fake_kwargs)

    async def scenario():
        await fake.start(monkeypatch)
        try:
            communicator, started = await start_session(start_for(member))
            for seq in range(10):
                await communicator.send_to(bytes_data=frame(seq))
            await communicator.send_json_to({'type': 'stop'})
            messages = await read_until(communicator, 'stopped')
            await communicator.disconnect()
            await consumers.wait_for_finalizers()
            return started, messages
        finally:
            await fake.stop()

    started, messages = async_to_sync(scenario)()
    [unavailable] = [m for m in messages if m['kind'] == 'error']
    assert unavailable['code'] == 'transcription_unavailable' and expected in unavailable['message']
    assert 'test-soniox-key' not in json.dumps(messages)
    assert messages[-1]['frames'] == 10  # recording carried on
    conversation = Conversation.objects.get(id=started['conversation_id'])
    assert conversation.status == Conversation.Status.PROCESSING  # the post-session pass still runs
    assert post_session == [(str(conversation.id), conversation.audio_path)]


def test_without_a_soniox_key_records_but_does_not_transcribe(member, start_for, soniox, settings, post_session):
    settings.SONIOX_API_KEY = ''

    async def scenario():
        communicator, started = await start_session(start_for(member))
        notice = await communicator.receive_json_from(timeout=TIMEOUT)
        await communicator.send_to(bytes_data=frame(0))
        await communicator.send_json_to({'type': 'stop'})
        await read_until(communicator, 'stopped')
        await communicator.disconnect()
        await consumers.wait_for_finalizers()
        return started, notice

    started, notice = async_to_sync(scenario)()
    assert (notice['code'], notice['message']) == ('transcription_unavailable', 'Live transcription is not configured.')
    assert Conversation.objects.get(id=started['conversation_id']).status == Conversation.Status.FAILED
    assert post_session == []


def pcm(value):
    return struct.pack(f'<{FRAME_SAMPLES}h', *([value] * FRAME_SAMPLES))


def session_metrics(caplog):
    [line] = [r.getMessage() for r in caplog.records if ' metrics ' in r.getMessage()]
    return json.loads(line.split(' metrics ', 1)[1])


def test_late_frames_are_saved_in_order_but_not_sent_to_soniox(member, start_for, soniox, post_session,
                                                                recordings_dir, monkeypatch):
    fake = FakeSoniox()

    async def scenario():
        await fake.start(monkeypatch)
        try:
            communicator, started = await start_session(start_for(member))
            for seq in [0, 1, 4, 2, 3, 5]:  # 2 and 3 arrive after 4: they fill the gap late
                await communicator.send_to(bytes_data=frame(seq, value=seq + 1))
            await communicator.send_json_to({'type': 'stop'})
            messages = await read_until(communicator, 'stopped')
            await communicator.disconnect()
            await consumers.wait_for_finalizers()
            return started['conversation_id'], messages
        finally:
            await fake.stop()

    conversation_id, messages = async_to_sync(scenario)()
    assert [m for m in messages if m['kind'] == 'gap'] == [{'type': 'update', 'kind': 'gap', 'expected': 2}]
    assert messages[-1]['frames'] == 6
    # Soniox got only the frames that were in order when they arrived: 0, 1, 4, 5.
    assert bytes(fake.audio) == b''.join(pcm(seq + 1) for seq in [0, 1, 4, 5])
    # The saved recording has every frame, the late ones in their own place.
    with wave.open(str(recordings_dir / f'{conversation_id}.wav'), 'rb') as wav:
        assert wav.readframes(wav.getnframes()) == b''.join(pcm(seq + 1) for seq in range(6))


@pytest.mark.parametrize('order, expected', [
    (list(range(20)), {
        'expected_frame_count': 20, 'audio_frames_received': 20, 'received_to_expected': 1.0, 'missing_frames': 0,
        'duplicate_frames': 0, 'late_frames': 0, 'audio_frames_forwarded': 20, 'forwarded_to_received': 1.0,
        'pcm_samples_received': 32000, 'pcm_samples_forwarded': 32000, 'audio_duration_ms': 2000,
        'stt_audio_processed_ms': 2000, 'transcription_lost': False,
    }),
    ([0, 1, 4, 2, 3, 5], {  # late frames: kept in the recording, not forwarded
        'audio_frames_received': 6, 'late_frames': 2, 'audio_frames_forwarded': 4, 'forwarded_to_received': 0.667,
        'audio_duration_ms': 600, 'stt_audio_processed_ms': 400,
    }),
], ids=['in_order', 'late_frames'])
def test_session_metrics_show_every_frame_received_and_forwarded(order, expected, member, start_for, soniox,
                                                                 post_session, monkeypatch, caplog):
    caplog.set_level('INFO', logger='apps.conversations.consumers')

    conversation = run_session(FakeSoniox(), member, start_for, monkeypatch, [frame(seq) for seq in order])

    metrics = session_metrics(caplog)
    assert metrics['conversation_id'] == str(conversation.id)
    assert {key: metrics[key] for key in expected} == expected
    assert metrics['recording_duration_ms'] >= 0 and metrics['stt_connect_ms'] >= 0
    # Numbers and ids only: nothing from the audio itself is logged.
    assert all(isinstance(v, (int, float, bool, str, type(None))) for v in metrics.values())


def test_phone_disconnect_still_finishes_upstream_and_saves(member, start_for, soniox, post_session, monkeypatch):
    fake = FakeSoniox(BOOTH_SCRIPT, BOOTH_ON_END)

    async def scenario():
        await fake.start(monkeypatch)
        try:
            communicator, started = await start_session(start_for(member))
            for seq in range(6):
                await communicator.send_to(bytes_data=frame(seq))
            await communicator.receive_json_from(timeout=TIMEOUT)  # live text is flowing; then vanish
            await communicator.disconnect()
            await consumers.wait_for_finalizers()
            return started['conversation_id']
        finally:
            await fake.stop()

    conversation_id = async_to_sync(scenario)()
    assert fake.ended  # the stream was ended properly, so Soniox sent the last tokens
    conversation = Conversation.objects.get(id=conversation_id)
    assert [s.text for s in conversation.segments.order_by('order')] == ['Hello welcome to the booth.', 'Thanks a lot']
    assert post_session == [(conversation_id, conversation.audio_path)]


def test_stream_sends_a_keepalive_while_no_audio_flows(monkeypatch):
    fake = FakeSoniox()
    monkeypatch.setattr(soniox_stream, 'KEEPALIVE_AFTER_SECONDS', 0.05)
    monkeypatch.setattr(soniox_stream, 'KEEPALIVE_CHECK_SECONDS', 0.05)

    async def on_message(message):
        pass

    async def scenario():
        import asyncio

        await fake.start(monkeypatch)
        try:
            stream = SonioxStream('k', model='stt-rt-v5', on_message=on_message)
            await stream.connect()
            await asyncio.sleep(0.3)
            await stream.send_audio(b'')  # an empty chunk is never sent
            await stream.terminate()
        finally:
            await fake.stop()

    async_to_sync(scenario)()
    assert fake.text_messages and set(map(json.dumps, fake.text_messages)) == {'{"type": "keepalive"}'}
    assert fake.ended and fake.audio == bytearray()
    assert 'language_hints' not in fake.configs[0] and 'client_reference_id' not in fake.configs[0]


def test_an_unreachable_soniox_raises_streaming_error(monkeypatch):
    monkeypatch.setattr(soniox_stream, 'STREAMING_URL', 'ws://127.0.0.1:9/transcribe-websocket')
    monkeypatch.setattr(soniox_stream, 'CONNECT_TIMEOUT', 2)

    async def scenario():
        stream = SonioxStream('k', model='stt-rt-v5', on_message=lambda m: None)
        with pytest.raises(StreamingError, match='Could not reach Soniox'):
            await stream.connect()

    async_to_sync(scenario)()


def run_session(fake, member, start_for, monkeypatch, frames):
    """One recording against `fake`: send `frames`, stop, wait until it is saved. Returns the conversation."""
    async def scenario():
        await fake.start(monkeypatch)
        try:
            communicator, started = await start_session(start_for(member))
            for data in frames:
                await communicator.send_to(bytes_data=data)
            await communicator.send_json_to({'type': 'stop'})
            await read_until(communicator, 'stopped')
            await communicator.disconnect()
            await consumers.wait_for_finalizers()
            return started['conversation_id']
        finally:
            await fake.stop()

    return Conversation.objects.get(id=async_to_sync(scenario)())


def test_a_silent_microphone_is_marked_no_speech_and_skips_the_final_pass(member, start_for, soniox, post_session,
                                                                         monkeypatch):
    conversation = run_session(FakeSoniox(), member, start_for, monkeypatch, [frame(seq, value=0) for seq in range(25)])

    assert conversation.status == Conversation.Status.FAILED
    assert conversation.error_message == consumers.SILENT_MIC_ERROR
    assert conversation.error_message.startswith('No speech captured')
    assert post_session == []  # nothing goes to Soniox's paid async API


def test_an_unqueued_post_session_pass_fails_the_conversation_instead_of_leaving_it_processing(
        member, start_for, soniox, monkeypatch):
    def broker_down(cid, path):
        raise ConnectionError('Error 111 connecting to redis:6379. Connection refused.')

    monkeypatch.setattr(consumers, 'start_post_session', broker_down)
    fake = FakeSoniox(BOOTH_SCRIPT, BOOTH_ON_END)
    conversation = run_session(fake, member, start_for, monkeypatch, [frame(seq) for seq in range(6)])

    assert conversation.status == Conversation.Status.FAILED
    assert conversation.error_message == sessions.POST_SESSION_NOT_QUEUED_ERROR
    assert [s.text for s in conversation.segments.order_by('order')] == ['Hello welcome to the booth.', 'Thanks a lot']


def test_a_queued_post_session_pass_leaves_the_conversation_processing(member, start_for, soniox, post_session,
                                                                     monkeypatch):
    fake = FakeSoniox(BOOTH_SCRIPT, BOOTH_ON_END)
    conversation = run_session(fake, member, start_for, monkeypatch, [frame(seq) for seq in range(6)])

    assert conversation.status == Conversation.Status.PROCESSING
    assert conversation.error_message == ''
    assert post_session == [(str(conversation.id), conversation.audio_path)]


@pytest.mark.parametrize('pcm, silent', [(b'', True), (bytes(3200), True), (bytes(10) + b'\x01\x00', False)])
def test_digital_silence_means_every_byte_is_zero(pcm, silent):
    assert consumers.is_digital_silence(pcm) is silent


def test_live_segments_are_kept_next_to_the_final_ones(member, start_for, soniox, post_session, monkeypatch):
    fake = FakeSoniox(BOOTH_SCRIPT, BOOTH_ON_END)
    conversation = run_session(fake, member, start_for, monkeypatch, [frame(seq) for seq in range(6)])
    live = [
        {'order': 0, 'speaker_label': '1', 'speaker': 'Person 1', 'text': 'Hello welcome to the booth.',
         'start_ms': 0, 'end_ms': 1200},
        {'order': 1, 'speaker_label': '2', 'speaker': 'Person 2', 'text': 'Thanks a lot', 'start_ms': 1500, 'end_ms': 2100},
    ]
    assert conversation.live_segments == live

    tasks._replace_with_async_segments(conversation.id, {
        'segments': [{'order': 0, 'speaker_label': '1', 'speaker': 'Person 1', 'text': 'Hello, welcome. Thanks a lot.',
                      'start_ms': 0, 'end_ms': 2100, 'words': []}],
        'speaker_names': {'1': 'Person 1'},
        'language_code': 'en',
    })
    conversation.refresh_from_db()

    assert [s.source for s in conversation.segments.all()] == ['async']
    assert conversation.live_segments == live  # the final pass doesn't touch them
    data = ConversationDetailSerializer(conversation, context={}).data
    assert data['live_segments'] == live
    assert [s['text'] for s in data['segments']] == ['Hello, welcome. Thanks a lot.']
