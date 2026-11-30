"""WebSocket consumer for booth conversations: one connection = one Conversation.

Contract (docs/ai-notetaker.md) — exactly four message types:
- start   client -> server, JSON:
          {"type": "start", "token": "<jwt>", "workspace_id": "<uuid>", "consent": true,
           "sample_rate": 16000 | 48000, "encoding": "pcm_s16le", "channels": 1,
           "event_id": "<uuid>" (optional), "lead_id": "<uuid>" (optional),
           "timezone": "<IANA name>" (optional, e.g. "Asia/Kolkata"; an unknown one is ignored)}
          workspace_id may be left out when event_id is sent; if both are sent they must match.
- trigger client -> server, binary: 4-byte big-endian uint32 sequence number + PCM16 mono audio
- update  server -> client, JSON — the only thing the server sends: {"type": "update", "kind": ...}
          kinds: started, transcript, progress, gap, error, stopped
- stop    client -> server, JSON: {"type": "stop"} (optional "mic" report)

The login token travels inside "start" (never in the URL or headers). Audio is forwarded to
Soniox's real-time API as it arrives and turns come back as "transcript" updates. "stop" or a
disconnect finishes transcription and saves the WAV, the Conversation and its segments; the
recording then goes to Soniox's async API for a better pass (tasks.reprocess_conversation).
"""
import asyncio
import json
import logging
import struct
import time
import uuid
import wave
from pathlib import Path

from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncJsonWebsocketConsumer
from django.conf import settings

from apps.conversations.models import Conversation
from apps.conversations.services import stt
from apps.conversations.services.live_transcript import SonioxLiveTranscript
from apps.conversations.services.recording_time import valid_timezone
from apps.conversations.services.soniox_stream import SonioxStream, StreamingError
from apps.conversations.services.stt_context import context_for
from apps.conversations.services.sessions import (
    ConversationAccessError,
    ConversationStartError,
    LIVE_HEARTBEAT_SECONDS,
    discard_recording,
    mark_post_session_not_queued,
    mark_save_failed,
    save_live_result,
    start_conversation,
    touch_live,
)
from apps.conversations.tasks import start_post_session
from apps.notifications.middleware import get_user_from_token

logger = logging.getLogger(__name__)

SAMPLE_RATE = 16000  # the default, and what the mobile app sends
SAMPLE_RATES = (16000, 48000)  # the web recorder sends 48 kHz (no downsampling in the browser)
SAMPLE_WIDTH = 2  # bytes per PCM16 sample
AUDIO_FORMAT = {'encoding': 'pcm_s16le', 'channels': 1}
SEQ_HEADER = struct.Struct('>I')
# Whole binary message at 16 kHz (0.5 s of audio); a normal 100 ms frame is 4 + 3200 bytes. Scales
# with the rate: 48000 bytes at 48 kHz, where a 100 ms frame is 4 + 9600 bytes (max_frame_bytes).
MAX_FRAME_BYTES = 16000
MIC_NOISE_MODES = ('off', 'on', 'auto')


def max_frame_bytes(sample_rate):
    return MAX_FRAME_BYTES * sample_rate // SAMPLE_RATE


def mic_report(value):
    """
    The page's microphone report from "stop" (test/tuning data, never trusted for anything else):
    the room level it measured at Start, the mode it applied, whether noise suppression ended up on
    and the AudioContext rate. Unknown keys and out-of-range values are dropped.
    """
    if not isinstance(value, dict):
        return {}
    report = {}
    level = value.get('ambient_dbfs')
    if isinstance(level, (int, float)) and not isinstance(level, bool) and -120 <= level <= 0:
        report['ambient_dbfs'] = round(float(level), 1)
    if value.get('noise_mode') in MIC_NOISE_MODES:
        report['applied_noise_mode'] = value['noise_mode']
    if isinstance(value.get('noise_suppression'), bool):
        report['noise_suppression'] = value['noise_suppression']
    rate = value.get('context_sample_rate')
    if isinstance(rate, int) and not isinstance(rate, bool) and 8000 <= rate <= 192000:
        report['context_sample_rate'] = rate
    return report


START_TIMEOUT_SECONDS = 5
PROGRESS_INTERVAL_SECONDS = 1
MISSING_LOG_LIMIT = 50

CLOSE_SAVE_FAILED = 1011
CLOSE_UNAUTHENTICATED = 4001
CLOSE_INVALID_START = 4400
CLOSE_FORBIDDEN = 4403
CLOSE_START_TIMEOUT = 4408

RECORDINGS_DIR = Path(settings.BASE_DIR) / 'tmp_recordings'

# Every sample zero: the browser got no sound at all (mic muted, blocked, or held by another app).
SILENT_MIC_ERROR = (
    'No speech captured: the microphone sent only silence. '
    "Check that it isn't muted or used by another app."
)


def is_digital_silence(pcm):
    """True when there is no audio or every byte is zero (real rooms are never exactly zero)."""
    return not pcm.strip(b'\x00')

# Saving runs in its own task so it outlives the consumer: daphne cancels a consumer
# shortly after the phone disconnects, and the conversation must still be saved.
_finalizers = set()


async def wait_for_finalizers():
    """Wait until every session that has ended is fully saved (used by tests)."""
    while _finalizers:
        await asyncio.gather(*list(_finalizers), return_exceptions=True)


def parse_uuid(value):
    try:
        return uuid.UUID(str(value)) if value is not None else None
    except ValueError:
        return None


def find_missing(seqs, limit=MISSING_LOG_LIMIT):
    """Return (count, first `limit` numbers) of the gaps in 0..max(seqs)."""
    if not seqs:
        return 0, []
    count = max(seqs) + 1 - len(seqs)
    missing = []
    expected = 0
    for seq in sorted(seqs):
        missing.extend(range(expected, min(seq, expected + limit - len(missing))))
        if len(missing) >= limit:
            break
        expected = seq + 1
    return count, missing


def write_wav(path, pcm, sample_rate=SAMPLE_RATE):
    """The recording at the rate the phone sent: the final pass uploads this file as is."""
    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), 'wb') as wav:
        wav.setnchannels(1)
        wav.setsampwidth(SAMPLE_WIDTH)
        wav.setframerate(sample_rate)
        wav.writeframes(pcm)


def display_path(path):
    """tmp_recordings/<id>.wav relative to the backend folder when possible."""
    try:
        return path.relative_to(settings.BASE_DIR).as_posix()
    except ValueError:
        return str(path)


class VoiceConsumer(AsyncJsonWebsocketConsumer):
    """
    One recording session per connection. Frames are kept in memory keyed by
    sequence number, so duplicates are dropped and late frames still land in
    order when the WAV is written. In-order frames are also forwarded to a
    Soniox real-time session whose turns are pushed back to the phone.
    """

    # No channel layer: this consumer never uses groups, and listening on the Redis layer means a
    # blocking Redis read for the whole session. A Redis read timeout there (seen on Railway,
    # 5 s after connect) crashes the consumer mid-recording, before disconnect() can save it.
    channel_layer_alias = None

    async def connect(self):
        self.user = None
        self.session_id = None
        self.frames = {}
        self.total_bytes = 0
        self.duplicates = 0
        self.gaps = 0
        self.expected_seq = 0
        self.last_seq = None
        self.finishing = False
        self.phone_connected = False
        self.transcript = SonioxLiveTranscript()
        self.upstream = None
        self.transcription_configured = False
        self.transcription_error = ''
        self.transcription_lost = False
        self.audio_path = ''
        self.silent_audio = False
        self.sample_rate = SAMPLE_RATE  # set from "start"
        self.mic = {}  # the page's microphone report, from "stop"
        self.progress_task = None
        # Session metrics (counts and timings only, never audio): see _metrics().
        self.started_at = None  # time.monotonic() when "started" was sent
        self.finished_at = None
        self.connect_seconds = None
        self.late_frames = 0
        self.frames_forwarded = 0
        self.bytes_forwarded = 0
        self.audio_processed_ms = None  # how much audio Soniox says it transcribed

        # Login happens in "start", so anyone may open the socket — for START_TIMEOUT_SECONDS.
        await self.accept()
        self.phone_connected = True
        self.start_timer = asyncio.ensure_future(self._close_if_not_started())

    async def disconnect(self, close_code):
        self.phone_connected = False
        for task in (self.start_timer, self.progress_task):
            if task:
                task.cancel()
        if self.session_id and not self.finishing:
            logger.info('Voice session %s disconnected without stop (code %s)', self.session_id, close_code)
            self._finish()

    async def receive(self, text_data=None, bytes_data=None, **kwargs):
        if bytes_data is not None:
            await self.trigger_api(bytes_data)
            return

        try:
            message = json.loads(text_data)
        except (TypeError, ValueError):
            message = None
        kind = message.get('type') if isinstance(message, dict) else None
        if kind == 'start':
            await self.start_api(message)
        elif kind == 'stop':
            await self.stop_api(message)
        else:
            await self._error('unknown_type', f'Unknown message type: {kind!r}.')

    # --- server -> phone ---------------------------------------------------------

    # UPDATE API
    async def update_api(self, kind, **fields):
        await self._to_phone({'type': 'update', 'kind': kind, **fields})

    async def _error(self, code, message):
        """Report a problem; the connection stays open."""
        logger.info('Voice session %s: error %s: %s', self.session_id or '-', code, message)
        await self.update_api('error', code=code, message=message)

    async def _reject(self, code, message, close_code):
        """Report a problem and close the connection."""
        await self._error(code, message)
        await self.close(code=close_code)

    async def _to_phone(self, message):
        """Send to the phone if it is still there; the session carries on either way."""
        if not self.phone_connected:
            return
        try:
            await self.send_json(message)
        except Exception:
            logger.debug('Voice session %s: could not reach the phone', self.session_id)

    # --- start -------------------------------------------------------------------

    async def _close_if_not_started(self):
        await asyncio.sleep(START_TIMEOUT_SECONDS)
        if not self.session_id and self.phone_connected:
            await self._reject(
                'start_timeout', f'No "start" message within {START_TIMEOUT_SECONDS} seconds.',
                CLOSE_START_TIMEOUT,
            )

    # START API
    async def start_api(self, message):
        if self.session_id:
            await self._error('already_started', 'This connection already has a session.')
            return

        workspace_id = parse_uuid(message.get('workspace_id'))
        event_id = parse_uuid(message.get('event_id'))
        lead_id = parse_uuid(message.get('lead_id'))
        bad_ids = [
            key for key, value in (('workspace_id', workspace_id), ('event_id', event_id), ('lead_id', lead_id))
            if message.get(key) is not None and not value
        ]
        bad_format = [key for key, value in AUDIO_FORMAT.items() if message.get(key) != value]
        sample_rate = message.get('sample_rate')
        if sample_rate not in SAMPLE_RATES or isinstance(sample_rate, bool):
            bad_format.append('sample_rate')
        if bad_ids or not (workspace_id or event_id) or bad_format:
            await self._reject(
                'invalid_start',
                '"start" needs a workspace_id UUID (or an event_id UUID), optional event_id and lead_id '
                'UUIDs, sample_rate 16000 or 48000, encoding "pcm_s16le" and channels 1.',
                CLOSE_INVALID_START,
            )
            return
        if message.get('consent') is not True:
            await self._reject(
                'consent_required', '"consent" must be true: the visitor has to agree to be recorded.',
                CLOSE_INVALID_START,
            )
            return

        # Only the token inside "start" counts. The user that the shared JWTAuthMiddleware may put
        # on the scope (from a subprotocol or its deprecated ?token= URL fallback) is ignored on purpose.
        token = message.get('token')
        user = await get_user_from_token(token) if isinstance(token, str) and token else None
        if not user or not user.is_authenticated:
            await self._reject('unauthenticated', 'The token is missing, invalid or expired.', CLOSE_UNAUTHENTICATED)
            return

        try:
            conversation = await database_sync_to_async(start_conversation)(
                user, workspace_id=workspace_id, event_id=event_id, lead_id=lead_id,
                # Optional: only for reading dates the visitor says, so a bad one is dropped, not rejected.
                timezone_name=valid_timezone(message.get('timezone')),
            )
        except ConversationStartError as exc:
            await self._reject('invalid_start', str(exc), CLOSE_INVALID_START)
            return
        except ConversationAccessError as exc:
            await self._reject('forbidden', str(exc), CLOSE_FORBIDDEN)
            return

        self.start_timer.cancel()
        self.user = user
        self.session_id = str(conversation.id)
        self.sample_rate = sample_rate
        logger.info(
            'Voice session %s started in workspace %s (event %s) by %s',
            self.session_id, conversation.workspace_id, conversation.event_id, user.id,
        )
        connecting = time.monotonic()
        transcribing = await self._open_upstream()
        self.connect_seconds = time.monotonic() - connecting
        # "mic": how the page should set up noise suppression (settings.VOICE_MIC_NOISE_*).
        await self.update_api('started', conversation_id=self.session_id, mic=self._mic_config())
        self.started_at = time.monotonic()
        if not transcribing:
            # Recording still works; the post-session pass can transcribe it later.
            await self._error('transcription_unavailable', self.transcription_error)
        self.progress_task = asyncio.ensure_future(self._send_progress())

    @staticmethod
    def _mic_config():
        return {'noise_mode': settings.VOICE_MIC_NOISE_MODE, 'threshold_dbfs': settings.VOICE_MIC_NOISE_THRESHOLD_DBFS}

    def _audio_settings(self):
        """Stored on the conversation (audio_settings) for tuning: the setting, and what the page measured and did."""
        return {'sample_rate': self.sample_rate, 'noise_mode_setting': settings.VOICE_MIC_NOISE_MODE,
                'noise_threshold_dbfs': settings.VOICE_MIC_NOISE_THRESHOLD_DBFS, **self.mic}

    async def _open_upstream(self):
        if not stt.is_configured():
            self.transcription_error = 'Live transcription is not configured.'
            return False
        self.transcription_configured = True
        stream = SonioxStream(
            settings.SONIOX_API_KEY.strip(),
            model=settings.SONIOX_LIVE_MODEL,
            sample_rate=getattr(self, 'sample_rate', SAMPLE_RATE),
            language_hints=settings.SONIOX_LANGUAGE_HINTS,
            reference_id=self.session_id,
            context=await database_sync_to_async(context_for)(self.session_id),
            on_message=self._on_transcript_message,
            on_lost=self._on_transcription_lost,
        )
        try:
            await stream.connect()
        except StreamingError as exc:
            logger.warning('Voice session %s: live transcription unavailable: %s', self.session_id, exc)
            self.transcription_error = f'Live transcription is unavailable: {exc}'
            return False
        self.upstream = stream
        logger.info('Voice session %s: Soniox live stream open', self.session_id)
        return True

    async def _on_transcript_message(self, message):
        for update in self.transcript.apply_response(message):
            await self._to_phone(update)
        if message.get('finished') and message.get('final_audio_proc_ms') is not None:
            self.audio_processed_ms = message['final_audio_proc_ms']

    async def _on_transcription_lost(self, reason):
        if self.transcription_lost:
            return
        self.transcription_lost = True
        logger.warning('Voice session %s: live transcription stopped: %s', self.session_id, reason)
        await self._error('transcription_unavailable', f'Live transcription stopped: {reason}')

    async def _send_progress(self):
        last_touch = time.monotonic()
        while True:
            await asyncio.sleep(PROGRESS_INTERVAL_SECONDS)
            if self.finishing or not self.phone_connected:
                return
            if time.monotonic() - last_touch >= LIVE_HEARTBEAT_SECONDS:
                last_touch = time.monotonic()
                try:
                    # Shows the row still has a socket behind it (sessions.is_abandoned).
                    await database_sync_to_async(touch_live)(self.session_id)
                except Exception:
                    logger.warning('Voice session %s: heartbeat failed', self.session_id, exc_info=True)
            await self.update_api(
                'progress',
                frames=len(self.frames),
                seconds=round(self.total_bytes / (self.sample_rate * SAMPLE_WIDTH), 3),
                last_seq=self.last_seq,
            )

    # --- trigger (binary audio) ----------------------------------------------------

    # TRIGGER API
    async def trigger_api(self, data):
        if not self.session_id:
            await self._error('not_started', 'Send "start" before audio.')
            return
        if self.finishing:
            return
        limit = max_frame_bytes(self.sample_rate)
        if len(data) > limit:
            await self._error('frame_too_large', f'Frames can be at most {limit} bytes; got {len(data)}.')
            return
        if len(data) < SEQ_HEADER.size or (len(data) - SEQ_HEADER.size) % SAMPLE_WIDTH:
            await self._error(
                'invalid_frame', 'A frame is a 4-byte sequence number followed by 16-bit samples.',
            )
            return

        (seq,) = SEQ_HEADER.unpack_from(data)
        pcm = data[SEQ_HEADER.size:]
        if seq in self.frames:
            self.duplicates += 1
            logger.debug('Voice session %s: ignored duplicate frame %d', self.session_id, seq)
            return

        late = seq < self.expected_seq
        if seq > self.expected_seq:
            self.gaps += 1
            logger.warning(
                'Voice session %s: gap, expected frame %d but got %d', self.session_id, self.expected_seq, seq,
            )
            await self.update_api('gap', expected=self.expected_seq)

        self.frames[seq] = pcm
        self.total_bytes += len(pcm)
        self.last_seq = seq if self.last_seq is None else max(self.last_seq, seq)
        logger.debug(
            'Voice session %s: frame %d (%d bytes), %d frames / %d bytes so far',
            self.session_id, seq, len(pcm), len(self.frames), self.total_bytes,
        )
        if late:
            # It fills an earlier gap: it lands in place in the WAV, but the live stream has
            # already moved past it, so Soniox doesn't get it.
            logger.info('Voice session %s: late frame %d kept for the recording only', self.session_id, seq)
            self.late_frames += 1
            return
        self.expected_seq = seq + 1
        if self.upstream and not self.upstream.ended:
            try:
                await self.upstream.send_audio(pcm)
            except Exception as exc:
                await self._on_transcription_lost(f'sending audio failed ({exc!r})')
            else:
                self.frames_forwarded += 1
                self.bytes_forwarded += len(pcm)

    # --- stop ----------------------------------------------------------------------

    # STOP API
    async def stop_api(self, message=None):
        if not self.session_id:
            await self._error('not_started', 'Nothing to stop: send "start" first.')
            return
        if not self.finishing:
            # Optional "mic": the page's room-level measurement and noise mode, kept for tuning.
            self.mic = mic_report((message or {}).get('mic'))
            self._finish()

    def _finish(self):
        """Save the session in a task that keeps running if the phone goes away."""
        self.finishing = True
        self.finished_at = time.monotonic()
        if self.progress_task:
            self.progress_task.cancel()
        task = asyncio.ensure_future(self._finalize())
        _finalizers.add(task)
        task.add_done_callback(_finalizers.discard)

    async def _finalize(self):
        try:
            seconds = await self._save()
        except Exception:
            logger.exception('Voice session %s: saving failed', self.session_id)
            try:
                await database_sync_to_async(mark_save_failed)(self.session_id)
            except Exception:
                logger.exception('Voice session %s: could not mark the failed save', self.session_id)
            if self.phone_connected:
                await self._reject('save_failed', 'Saving the conversation failed.', CLOSE_SAVE_FAILED)
            return

        if self.phone_connected:
            await self.update_api(
                'stopped',
                conversation_id=self.session_id,
                frames=len(self.frames),
                seconds=seconds,
                file=display_path(Path(self.audio_path)),
            )
            await self.close()

        if self.transcription_configured and not self.silent_audio:  # silence: nothing to pay Soniox for
            try:
                # Uploading can take a while, so keep it off the shared database thread. It also
                # deletes the WAV once Soniox has it.
                await database_sync_to_async(start_post_session, thread_sensitive=False)(
                    self.session_id, self.audio_path,
                )
            except Exception:
                logger.exception('Voice session %s: could not queue the post-session pass', self.session_id)
                await database_sync_to_async(mark_post_session_not_queued)(self.session_id)
        else:
            # No final pass: nothing will ever read the recording.
            await database_sync_to_async(discard_recording)(self.session_id, self.audio_path)

    def _metrics(self, segments, missing_count):
        """
        Where audio could go missing, as numbers (never audio): phone -> server (received vs
        expected frames), server -> Soniox (forwarded vs received), Soniox's own count of what it
        transcribed, and how much of the recording the live words cover. With the phone's pre-start
        buffer, audio_to_wall is a little above 1: speech from before "started" arrives at once.
        """
        def ratio(part, whole):
            return round(part / whole, 3) if whole else None

        audio_ms = round(self.total_bytes / (self.sample_rate * SAMPLE_WIDTH) * 1000)
        wall_ms = (
            round((self.finished_at - self.started_at) * 1000)
            if self.started_at is not None and self.finished_at is not None else None
        )
        expected = (self.last_seq + 1) if self.last_seq is not None else 0
        words = [w for s in segments for w in (s.get('words') or [])]
        return {
            'conversation_id': self.session_id,
            'recording_duration_ms': wall_ms,
            'audio_duration_ms': audio_ms,
            'audio_to_wall': ratio(audio_ms, wall_ms),
            'expected_frame_count': expected,
            'audio_frames_received': len(self.frames),
            'received_to_expected': ratio(len(self.frames), expected),
            'missing_frames': missing_count,
            'duplicate_frames': self.duplicates,
            'late_frames': self.late_frames,
            'audio_frames_forwarded': self.frames_forwarded,
            'forwarded_to_received': ratio(self.frames_forwarded, len(self.frames)),
            'pcm_samples_received': self.total_bytes // SAMPLE_WIDTH,
            'pcm_samples_forwarded': self.bytes_forwarded // SAMPLE_WIDTH,
            'stt_connect_ms': round(self.connect_seconds * 1000) if self.connect_seconds is not None else None,
            'stt_audio_processed_ms': self.audio_processed_ms,
            'transcription_lost': self.transcription_lost,
            'live_segments': len(segments),
            'live_words': len(words),
        }

    async def _save(self):
        if self.upstream:
            # Terminate makes Soniox send the last tokens before "finished".
            await self.upstream.terminate()
        # Close the last turn (final: true), also when the stream was lost before finishing.
        for update in self.transcript.finish():
            await self._to_phone(update)

        pcm = b''.join(self.frames[seq] for seq in sorted(self.frames))
        path = RECORDINGS_DIR / f'{self.session_id}.wav'
        await asyncio.to_thread(write_wav, path, pcm, self.sample_rate)

        seconds = round(len(pcm) / (self.sample_rate * SAMPLE_WIDTH), 3)
        logger.info(
            'Voice session %s saved %s: %d frames, %d bytes, %.3f s, %d duplicates ignored, %d gaps',
            self.session_id, path, len(self.frames), self.total_bytes, seconds, self.duplicates, self.gaps,
        )
        missing_count, missing = find_missing(self.frames.keys())
        if missing_count:
            logger.warning(
                'Voice session %s: %d missing sequence numbers, first %s',
                self.session_id, missing_count, missing,
            )

        self.audio_path = str(path)
        segments = self.transcript.segments()
        logger.info(
            'Voice session %s: %d transcript turns, speakers %s',
            self.session_id, len(segments), self.transcript.speakers.names,
        )
        metrics = self._metrics(segments, missing_count)
        logger.info('Voice session %s metrics %s', self.session_id, json.dumps(metrics))
        self.silent_audio = is_digital_silence(pcm)
        if self.silent_audio:
            logger.warning('Voice session %s: the recording is digital silence (all samples zero)', self.session_id)
            status, error_message = Conversation.Status.FAILED, SILENT_MIC_ERROR
        elif self.transcription_configured:
            status, error_message = Conversation.Status.PROCESSING, ''  # the post-session pass decides
        else:
            status, error_message = Conversation.Status.FAILED, 'Transcription is not configured.'
        await database_sync_to_async(save_live_result)(
            self.session_id,
            duration_seconds=seconds,
            audio_path=self.audio_path,
            speaker_names=self.transcript.speakers.names,
            segments=segments,
            stt_session_id=self.upstream.session_id if self.upstream else '',
            status=status,
            error_message=error_message,
            audio_settings=self._audio_settings(),
        )
        return seconds
