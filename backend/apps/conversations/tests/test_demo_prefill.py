"""The "Book demo" button: what it pre-fills from the conversation, and "Demo already booked"."""
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.conversations.models import Conversation
from apps.conversations.services.demo_prefill import demo_prefill, upcoming_demo
from apps.leads.models import DemoBooking

pytestmark = pytest.mark.django_db

KOLKATA = ZoneInfo('Asia/Kolkata')


def kolkata_day(days_ahead):
    return (timezone.now().astimezone(KOLKATA) + timedelta(days=days_ahead)).date()


def analysed(member, lead, demo=None, tz='Asia/Kolkata', **fields):
    analysis = {'summary': 'Rahul wants a demo.', 'demo': demo or {}}
    return Conversation.objects.create(
        event=member.event, lead=lead, created_by=member.user, status=Conversation.Status.READY,
        timezone=tz, analysis=analysis, **fields,
    )


def demo(days_ahead=2, time='15:00', **overrides):
    return {
        'requested': True, 'date': kolkata_day(days_ahead).isoformat(), 'time': time, 'duration_minutes': 45,
        'attendees': ['their CTO'], 'notes': 'Wants the badge flow', 'said_as': 'Monday at 3', 'confidence': 0.9,
        **overrides,
    }


@pytest.fixture
def lead(member, make_lead):
    return make_lead(member.workspace, member.event)


def test_a_said_day_and_time_are_read_in_the_recorders_timezone(member, lead):
    prefill = demo_prefill(analysed(member, lead, demo()))

    day = kolkata_day(2)
    start = datetime.fromisoformat(prefill['start'])
    assert start == datetime.combine(day, datetime.min.time().replace(hour=15)).replace(tzinfo=KOLKATA)
    assert datetime.fromisoformat(prefill['end']) - start == timedelta(minutes=45)
    assert prefill == {
        'requested': True, 'date': day.isoformat(), 'start': prefill['start'], 'end': prefill['end'],
        'duration_minutes': 45, 'timezone': 'Asia/Kolkata',
        'notes': 'Wants the badge flow\nAttendees: their CTO\nSaid: "Monday at 3"',
    }


def test_a_time_without_a_duration_gets_30_minutes(member, lead):
    prefill = demo_prefill(analysed(member, lead, demo(duration_minutes=None)))
    assert datetime.fromisoformat(prefill['end']) - datetime.fromisoformat(prefill['start']) == timedelta(minutes=30)


def test_a_day_without_a_time_prefills_only_the_date(member, lead):
    prefill = demo_prefill(analysed(member, lead, demo(time=None)))
    assert (prefill['date'], prefill['start'], prefill['end']) == (kolkata_day(2).isoformat(), None, None)


@pytest.mark.parametrize('case', ['no timezone', 'unsure', 'not requested', 'past day', 'too far'])
def test_no_date_when_it_is_not_clear(member, lead, case):
    conversation = {
        'no timezone': lambda: analysed(member, lead, demo(), tz=''),
        'unsure': lambda: analysed(member, lead, demo(confidence=0.5)),
        'not requested': lambda: analysed(member, lead, demo(requested=False)),
        'past day': lambda: analysed(member, lead, demo(days_ahead=-1)),
        'too far': lambda: analysed(member, lead, demo(days_ahead=400)),
    }[case]()

    prefill = demo_prefill(conversation)

    assert (prefill['date'], prefill['start'], prefill['end']) == (None, None, None)
    assert prefill['notes'].startswith('Wants the badge flow')  # the notes still help


def test_a_time_already_past_today_keeps_only_the_date(member, lead):
    earlier = (timezone.now().astimezone(KOLKATA) - timedelta(minutes=5))
    if earlier.date() != kolkata_day(0):
        pytest.skip('just after midnight in Kolkata')
    started = timezone.now() - timedelta(hours=1)
    conversation = analysed(member, lead, demo(days_ahead=0, time=earlier.strftime('%H:%M')), started_at=started)

    prefill = demo_prefill(conversation)

    assert (prefill['date'], prefill['start']) == (kolkata_day(0).isoformat(), None)


def test_nothing_to_prefill_without_a_lead_or_a_summary(member, lead):
    assert demo_prefill(analysed(member, None, demo())) is None
    empty = analysed(member, lead, demo())
    empty.analysis = {'summary': 'Nothing', 'nothing_to_summarise': True}
    assert demo_prefill(empty) is None


def booking(member, lead, start, status='scheduled'):
    return DemoBooking.objects.create(
        workspace=member.workspace, lead=lead, lead_name='Booth Visitor', lead_email=lead.email,
        start_time=start, end_time=start + timedelta(minutes=30), status=status, mode='google_meet',
    )


def test_the_next_upcoming_demo_is_found(member, lead):
    now = timezone.now()
    booking(member, lead, now - timedelta(days=1))  # already happened
    booking(member, lead, now + timedelta(days=1), status='cancelled')
    later = booking(member, lead, now + timedelta(days=5))
    sooner = booking(member, lead, now + timedelta(days=2), status='rescheduled')

    upcoming = upcoming_demo(lead.id)

    assert upcoming['id'] == str(sooner.id)
    assert upcoming['status'] == 'rescheduled' and upcoming['mode'] == 'google_meet'
    assert later.id != sooner.id


def test_no_upcoming_demo(member, lead):
    booking(member, lead, timezone.now() - timedelta(hours=2))
    assert upcoming_demo(lead.id) is None
    assert upcoming_demo(None) is None


def test_the_detail_api_has_what_the_book_demo_button_needs(member, lead):
    conversation = analysed(member, lead, demo())
    booked = booking(member, lead, timezone.now() + timedelta(days=3))
    client = APIClient()
    client.force_authenticate(user=member.user)

    body = client.get(f'/api/v1/{member.workspace.id}/conversations/{conversation.id}/').json()

    assert body['timezone'] == 'Asia/Kolkata'
    assert body['lead_details'] == {
        'id': str(lead.id), 'person': str(lead.person_id), 'first_name': 'Booth', 'last_name': 'Visitor',
        'display_name': lead.display_name, 'email': lead.email, 'company': '',
        'event': {'id': str(member.event.id), 'name': 'Voice Expo'},
    }
    assert body['upcoming_demo']['id'] == str(booked.id)
    assert body['demo_prefill']['date'] == kolkata_day(2).isoformat()


def test_the_detail_api_without_a_lead_has_no_demo_parts(member):
    conversation = analysed(member, None, demo())
    client = APIClient()
    client.force_authenticate(user=member.user)

    body = client.get(f'/api/v1/{member.workspace.id}/conversations/{conversation.id}/').json()

    assert (body['lead_details'], body['demo_prefill'], body['upcoming_demo']) == (None, None, None)
