"""
Server WAVs of live conversations are deleted once nothing needs them: right after the hand-over to
Soniox (whatever its outcome), or at the end of a session without a final pass. Kept only with DEBUG on.
"""
import pytest

from apps.conversations import tasks
from apps.conversations.models import Conversation
from apps.conversations.services import sessions, stt

pytestmark = pytest.mark.django_db

REAL_KEEP_RECORDINGS = sessions.keep_recordings  # conftest switches deleting off for the other tests


@pytest.fixture(autouse=True)
def deleting_on(settings, monkeypatch):
    monkeypatch.setattr(sessions, 'keep_recordings', REAL_KEEP_RECORDINGS)
    settings.DEBUG = False


@pytest.fixture
def recording(tmp_path, member):
    wav = tmp_path / 'c.wav'
    wav.write_bytes(b'RIFF' + bytes(100))
    conversation = Conversation.objects.create(
        event=member.event, created_by=member.user, status=Conversation.Status.PROCESSING, audio_path=str(wav),
    )
    return conversation, wav


@pytest.fixture
def handed_over(monkeypatch):
    queued = []
    monkeypatch.setattr(tasks.reprocess_conversation, 'delay', lambda *a, **kw: queued.append((a, kw)))
    return queued


@pytest.mark.parametrize('upload_works', [True, False])
def test_the_wav_is_deleted_after_the_hand_over_whatever_its_outcome(upload_works, recording, handed_over, monkeypatch):
    conversation, wav = recording

    def upload_audio(path):
        assert wav.exists()  # still there while it is being sent
        if not upload_works:
            raise stt.SonioxError('Soniox returned HTTP 500')
        return 'file-1'

    monkeypatch.setattr(stt, 'upload_audio', upload_audio)

    tasks.start_post_session(conversation.id, str(wav))

    assert not wav.exists()
    conversation.refresh_from_db()
    assert conversation.audio_path == ''
    assert handed_over[0][1]['file_id'] == ('file-1' if upload_works else None)


def test_with_debug_on_the_wav_is_kept(settings, recording, handed_over, monkeypatch):
    settings.DEBUG = True
    conversation, wav = recording
    monkeypatch.setattr(stt, 'upload_audio', lambda path: 'file-1')

    tasks.start_post_session(conversation.id, str(wav))

    assert wav.exists()
    conversation.refresh_from_db()
    assert conversation.audio_path == str(wav)


@pytest.mark.django_db(transaction=True)
def test_a_session_without_a_final_pass_deletes_its_wav_at_the_end(member, start_for, settings, monkeypatch,
                                                                    recordings_dir):
    """A silent microphone: no final pass, so nothing will ever read the recording."""
    from test_soniox_stream import FakeSoniox, frame, run_session  # bare name: the tests folder has no __init__

    from apps.conversations import consumers

    monkeypatch.setattr(consumers, 'start_post_session', lambda *a: pytest.fail('no final pass for silence'))
    settings.SONIOX_API_KEY, settings.SONIOX_LIVE_MODEL = 'k', 'stt-rt-v5'

    conversation = run_session(FakeSoniox(), member, start_for, monkeypatch, [frame(seq, value=0) for seq in range(5)])

    assert conversation.status == Conversation.Status.FAILED
    assert conversation.audio_path == ''
    assert not list(recordings_dir.glob('*'))  # no WAV and no other file next to it


def test_discarding_never_raises(recording):
    conversation, wav = recording
    wav.unlink()

    sessions.discard_recording(conversation.id, str(wav))  # already gone: fine
    sessions.discard_recording(conversation.id, '')  # nothing recorded: fine
