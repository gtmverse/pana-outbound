"""Upstream Soniox real-time WebSocket for one conversation.

Protocol (Soniox WebSocket API reference, checked 2026-10-08): connect with the key in the
Authorization header (never in the config message: api_key there is deprecated), send one JSON
config message, then raw PCM as binary frames. An empty text frame ends the audio; Soniox then
sends the last tokens and a response with "finished": true, and closes. Errors arrive as
{error_code, error_type, error_message} and Soniox closes the connection. With no audio or
keepalive for over 20 s, Soniox may close the connection, so a keepalive goes out after 10 s.

Interface: connect(), send_audio(), terminate(), close(), ended, error, on_message / on_lost. The phone never sees the key, and the key is never logged.
"""
import asyncio
import json
import logging
import time

import aiohttp

logger = logging.getLogger(__name__)

STREAMING_URL = 'wss://stt-rt.soniox.com/transcribe-websocket'
CONNECT_TIMEOUT = 10
TERMINATE_TIMEOUT = 30
KEEPALIVE_AFTER_SECONDS = 10
KEEPALIVE_CHECK_SECONDS = 5


class StreamingError(Exception):
    """The upstream session could not be opened."""


def stream_config(model, *, sample_rate=16000, language_hints=(), reference_id='', context=None):
    """
    The first message. No endpoint detection: Soniox's docs say it lowers speaker accuracy, and the
    stream is ended explicitly on stop. sample_rate is the phone's (16000 or 48000); `context` is
    services/stt_context.py's object.
    """
    config = {
        'model': model,
        'audio_format': 'pcm_s16le',
        'sample_rate': sample_rate,
        'num_channels': 1,
        'enable_speaker_diarization': True,
        'enable_language_identification': True,
    }
    if language_hints:
        config['language_hints'] = list(language_hints)
    if reference_id:
        config['client_reference_id'] = str(reference_id)
    if context:
        config['context'] = context
    return config


def error_text(message):
    """'402 organization_balance_exhausted: <message>' from a Soniox error response."""
    detail = ': '.join(filter(None, [message.get('error_type'), message.get('error_message')]))
    return f"{message.get('error_code')} {detail}".strip()


class SonioxStream:
    def __init__(self, api_key, *, model, on_message, on_lost=None, sample_rate=16000, language_hints=(),
                 reference_id='', context=None):
        self.api_key = api_key
        self.config = stream_config(model, sample_rate=sample_rate, language_hints=language_hints,
                                    reference_id=reference_id, context=context)
        self.on_message = on_message
        self.on_lost = on_lost
        self.session_id = ''  # Soniox real-time sessions have no id
        self.error = ''
        self.ended = False
        self.connected = False
        self.final_audio_proc_ms = None
        self._terminating = False
        self._last_sent = time.monotonic()
        self._session = None
        self._ws = None
        self._reader = None
        self._keepalive = None
        self._finished = asyncio.Event()

    async def connect(self):
        self._session = aiohttp.ClientSession()
        try:
            self._ws = await asyncio.wait_for(
                self._session.ws_connect(STREAMING_URL, headers={'Authorization': f'Bearer {self.api_key}'}),
                CONNECT_TIMEOUT,
            )
            await self._ws.send_str(json.dumps(self.config))
        except aiohttp.WSServerHandshakeError as exc:
            await self.close()
            raise StreamingError(f'Soniox refused the connection (HTTP {exc.status}).') from exc
        except (asyncio.TimeoutError, aiohttp.ClientError, OSError) as exc:
            await self.close()
            raise StreamingError(f'Could not reach Soniox: {exc!r}') from exc
        # Soniox doesn't acknowledge the config; a rejected one comes back as an error and a close,
        # which on_lost reports.
        self.connected = True
        self._last_sent = time.monotonic()
        self._reader = asyncio.ensure_future(self._read())
        self._keepalive = asyncio.ensure_future(self._keep_alive())

    async def _read(self):
        try:
            while True:
                msg = await self._ws.receive()
                if msg.type == aiohttp.WSMsgType.TEXT:
                    if await self._handle(json.loads(msg.data)):
                        break
                elif msg.type == aiohttp.WSMsgType.CLOSE:
                    if not self._finished.is_set():
                        self.error = self.error or f'Soniox closed the stream ({msg.data}: {msg.extra})'
                    break
                elif msg.type in (aiohttp.WSMsgType.CLOSING, aiohttp.WSMsgType.CLOSED, aiohttp.WSMsgType.ERROR):
                    break
        except Exception:
            logger.exception('Soniox stream: reader failed')
        finally:
            self.ended = True
            lost = not self._finished.is_set() and not self._terminating
            self._finished.set()
            if lost and self.connected and self.on_lost:
                await self.on_lost(self.error or 'Soniox stream ended unexpectedly.')

    async def _handle(self, message):
        """Pass one response on; True when the stream is over (finished or an error)."""
        if message.get('error_code') is not None:
            self.error = f'Soniox {error_text(message)}'
            logger.warning('Soniox stream error: %s', self.error)
            return True
        if message.get('final_audio_proc_ms') is not None:
            self.final_audio_proc_ms = message['final_audio_proc_ms']
        try:
            await self.on_message(message)
        except Exception:
            logger.exception('Soniox stream: handling a response failed')
        if message.get('finished'):
            self._finished.set()
            return True
        return False

    async def _keep_alive(self):
        """While no audio flows (the phone stalls), keep the session open."""
        try:
            while not self.ended and not self._terminating:
                await asyncio.sleep(KEEPALIVE_CHECK_SECONDS)
                if self.ended or self._terminating:
                    return
                if time.monotonic() - self._last_sent >= KEEPALIVE_AFTER_SECONDS:
                    await self._ws.send_str(json.dumps({'type': 'keepalive'}))
                    self._last_sent = time.monotonic()
        except (aiohttp.ClientError, ConnectionError, RuntimeError) as exc:
            logger.debug('Soniox stream: keepalive failed: %r', exc)

    async def send_audio(self, pcm):
        if self.ended or not pcm:
            return  # an empty binary frame is an empty chunk to Soniox anyway
        await self._ws.send_bytes(pcm)
        self._last_sent = time.monotonic()

    async def terminate(self, timeout=TERMINATE_TIMEOUT):
        """End the audio (empty text frame) and wait for "finished": the last tokens come first."""
        self._terminating = True
        if not self.ended:
            try:
                await self._ws.send_str('')
                await asyncio.wait_for(self._finished.wait(), timeout)
            except asyncio.TimeoutError:
                logger.warning('Soniox stream: not finished within %s s', timeout)
            except (aiohttp.ClientError, ConnectionError) as exc:
                logger.warning('Soniox stream: terminate failed: %r', exc)
        await self.close()

    async def close(self):
        self._terminating = True
        if self._keepalive is not None:
            self._keepalive.cancel()
        if self._ws is not None and not self._ws.closed:
            await self._ws.close()
        if self._reader is not None:
            try:
                await asyncio.wait_for(asyncio.shield(self._reader), 5)
            except (asyncio.TimeoutError, Exception):
                self._reader.cancel()
        if self._session is not None and not self._session.closed:
            await self._session.close()
