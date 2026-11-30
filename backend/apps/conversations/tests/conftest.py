import uuid
from types import SimpleNamespace

import pytest
from django.contrib.auth import get_user_model
from rest_framework_simplejwt.tokens import AccessToken

from apps.conversations import consumers
from apps.events.models import Event
from apps.leads.models import Lead, Person
from apps.workspaces.models import Workspace, WorkspaceMembership


def _make_member(role='admin'):
    user = get_user_model().objects.create_user(email=f'voice-{uuid.uuid4().hex[:8]}@example.com', password='x')
    workspace = Workspace.objects.create(name='Voice WS')
    WorkspaceMembership.objects.create(workspace=workspace, user=user, role=role, is_active=True)
    event = Event.objects.create(workspace=workspace, name='Voice Expo', owner=user)
    token = str(AccessToken.for_user(user))
    return SimpleNamespace(user=user, workspace=workspace, event=event, token=token)


def _make_lead(workspace, event):
    person = Person.objects.create(primary_email=f'{uuid.uuid4().hex[:8]}@visitor.com', full_name='Booth Visitor')
    return Lead.objects.create(
        workspace=workspace, event=event, person=person,
        first_name='Booth', last_name='Visitor', email=person.primary_email,
    )

def _start_message(member, **overrides):
    """A valid "start" for `member`; override or drop (value None) any field."""
    message = {
        'type': 'start', 'token': member.token, 'event_id': str(member.event.id), 'consent': True,
        'sample_rate': 16000, 'encoding': 'pcm_s16le', 'channels': 1,
    }
    message.update(overrides)
    return {key: value for key, value in message.items() if value is not None}

@pytest.fixture
def make_member():
    """Factory: a user with an active membership (admin by default), one event and an access token."""
    return _make_member

@pytest.fixture
def make_lead():
    return _make_lead

@pytest.fixture
def start_for():
    """Factory: start_for(member, consent=None, channels=2, ...) builds a "start" message."""
    return _start_message

@pytest.fixture
def member():
    return _make_member()

@pytest.fixture(autouse=True)
def no_real_soniox(settings):
    """backend/.env may hold a real key; tests must never spend credits or need the network."""
    settings.SONIOX_API_KEY = ''

@pytest.fixture(autouse=True)
def no_real_llm(settings):
    """Same for LLM keys: lead scoring's notes sentiment must fall back to its keyword scorer."""
    settings.OPENAI_API_KEY = ''
    settings.ANTHROPIC_API_KEY = ''

@pytest.fixture(autouse=True)
def quiet_progress(monkeypatch):
    """Progress updates would interleave with exact message checks; the progress test turns them on."""
    monkeypatch.setattr(consumers, 'PROGRESS_INTERVAL_SECONDS', 3600)

@pytest.fixture(autouse=True)
def recordings_dir(tmp_path, monkeypatch):
    monkeypatch.setattr(consumers, 'RECORDINGS_DIR', tmp_path)
    return tmp_path


@pytest.fixture(autouse=True)
def keep_recordings(monkeypatch):
    """Most tests read the saved WAV afterwards; test_recording_cleanup.py switches deleting back on."""
    from apps.conversations.services import sessions

    monkeypatch.setattr(sessions, 'keep_recordings', lambda: True)
