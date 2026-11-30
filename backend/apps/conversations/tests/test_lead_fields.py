"""
The AI fills empty lead fields from what the visitor said (analysis "lead_fields"): never
overwrites, reports a different value instead, remembers its own fills (ConversationLeadFill).
"""
from datetime import timedelta
from types import SimpleNamespace
from zoneinfo import ZoneInfo

import pytest
from django.utils import timezone

from apps.conversations import tasks
from apps.conversations.models import Conversation, ConversationLeadFill, ConversationSegment
from apps.conversations.services import analysis
from apps.conversations.services.lead_sync import ACTIVITY_ACTION, clean_website, company_size_for
from apps.leads.models import Lead, Person
from apps.leads.models.activity import LeadActivity
from apps.leads.models.note import LeadNote

pytestmark = pytest.mark.django_db

KOLKATA = ZoneInfo('Asia/Kolkata')
VISITOR = 'Person 2'


def said(value, confidence=0.95, said_by=VISITOR):
    return {'value': value, 'confidence': confidence, 'said_by': said_by}


def reply(**fields):
    """The AI's reply: a summary, the visitor (Person 2) and these lead_fields."""
    budget = fields.pop('budget_as_said', None)
    return {
        'summary': 'Rahul from Acme Expos runs 20 shows a year.\nWants pricing.',
        'contact_details': {'name': 'Rahul Mehta', 'said_by': VISITOR},
        'interest_level': {'level': None, 'reason': ''},
        'lead_fields': fields,
        'budget_as_said': budget,
    }


@pytest.fixture
def llm(monkeypatch):
    state = {'reply': reply()}
    monkeypatch.setattr(analysis, 'llm_json_chat', lambda *, system, user: state['reply'])
    return state


@pytest.fixture
def lead(member):
    """Only a first name: every other field empty."""
    person = Person.objects.create(full_name='Rahul')
    return Lead.objects.create(workspace=member.workspace, event=member.event, person=person, first_name='Rahul')


def recording(member, lead, tz='Asia/Kolkata', mode=Conversation.Mode.CONVERSATION):
    conversation = Conversation.objects.create(
        event=member.event, lead=lead, created_by=member.user, status=Conversation.Status.PROCESSING,
        mode=mode, timezone=tz,
    )
    ConversationSegment.objects.create(conversation=conversation, order=0, speaker_label='A', speaker='Person 1',
                                       text='Welcome to our booth.')
    ConversationSegment.objects.create(conversation=conversation, order=1, speaker_label='B', speaker=VISITOR,
                                       text="I'm Rahul Mehta from Acme Expos.")
    return conversation


@pytest.fixture
def conversation(member, lead):
    return recording(member, lead)


def finish(conversation):
    tasks._finish_with_analysis(conversation.id, '')
    conversation.refresh_from_db()
    return conversation


def activity_for(conversation):
    return LeadActivity.objects.get(id=conversation.lead_activity_id)


def fills(lead, **filters):
    return {(row.field, row.outcome) for row in ConversationLeadFill.objects.filter(lead=lead, **filters)}


def local_day(days_ahead):
    return (timezone.now().astimezone(KOLKATA) + timedelta(days=days_ahead)).date()


# --- filling --------------------------------------------------------------------------------

def test_every_field_the_visitor_said_fills_an_empty_lead(llm, conversation, lead):
    follow_up = local_day(3)
    llm['reply'] = reply(
        first_name=said('Rahul'), last_name=said('Mehta'), company=said('Acme Expos'), job_title=said('Ops Head'),
        whatsapp_phone=said('+91 98765 43210'), website=said('acmeexpos dot com'),
        city=said('Chennai'), state=said('Tamil Nadu'), country=said('India'), industry=said('Events'),
        department=said('Operations'), employee_count=said('1,200'), interested_in=said(['pricing', 'product_demo']),
        decision_role=said('decision_maker'), purchase_timeline=said('1_3_months'), deal_budget_range=said('5k_20k'),
        meeting_intent=said('yes'), customer_type=said('prospect'), next_action=said('call'),
        next_follow_up_date=said(follow_up.isoformat()), tech_stack=said('Excel'),
    )

    finish(conversation)

    lead.refresh_from_db()
    assert (lead.last_name, lead.company, lead.job_title) == ('Mehta', 'Acme Expos', 'Ops Head')
    assert (lead.whatsapp_phone, lead.website) == ('+919876543210', 'https://acmeexpos.com')
    assert (lead.city, lead.state, lead.country, lead.location_source) == ('Chennai', 'Tamil Nadu', 'India', 'contact')
    assert (lead.industry, lead.department, lead.tech_stack) == ('Events', 'Operations', 'Excel')
    assert (lead.employee_count, lead.company_size) == (1200, 'enterprise')
    assert lead.interested_in == ['pricing', 'product_demo']
    assert (lead.decision_role, lead.decision_maker) == ('decision_maker', True)
    assert (lead.purchase_timeline, lead.deal_budget_range, lead.meeting_intent) == ('1_3_months', '5k_20k', 'yes')
    assert (lead.customer_type, lead.next_action) == ('prospect', 'call')
    # A date said without a time: 09:00 in the recorder's timezone, like the lead form.
    assert lead.next_follow_up_date.astimezone(KOLKATA).replace(tzinfo=None).isoformat() == \
        f'{follow_up.isoformat()}T09:00:00'

    activity = activity_for(conversation)
    assert ('AI added from conversation: company, job title, last name, WhatsApp number, website, city, state, '
            'country, industry, department, employee count, company size, interested in, decision role, purchase '
            'timeline, budget, meeting intent, customer type, next action, next follow-up date, current tool '
            '(said by Person 2).') in activity.details
    assert activity.changes['decision_maker'] == {'old': False, 'new': True}
    assert activity.changes['employee_count'] == {'old': None, 'new': 1200}
    assert 'last_name' in activity.changes and 'next_follow_up_date' in activity.changes
    filled = fills(lead, outcome=ConversationLeadFill.Outcome.FILLED)
    assert ('website', 'filled') in filled and ('company_size', 'filled') in filled and len(filled) == 21


@pytest.mark.parametrize('spoken, expected', [
    ('acmeexpos dot com', 'https://acmeexpos.com'),
    ('www dot acme dot co dot in', 'https://www.acme.co.in'),
    ('https://acme.com/about', 'https://acme.com/about'),
    ('acme expos dot com', None),  # "acme expos": a guess, not a fact
    ('acme', None),  # no domain ending
    ('rahul@acme.com', None),  # an email, not a site
])
def test_spoken_websites_are_converted_only_when_unambiguous(spoken, expected):
    assert clean_website(spoken)[0] == expected


@pytest.mark.parametrize('count, size', [(1, 'startup'), (10, 'startup'), (11, 'smb'), (500, 'mid_market'),
                                         (501, 'enterprise')])
def test_company_size_is_the_bucket_of_the_stated_headcount(count, size):
    assert company_size_for(count) == size


def test_a_voice_note_fills_without_a_speaker(llm, member, lead):
    note = recording(member, lead, mode=Conversation.Mode.NOTE)
    llm['reply'] = reply(industry=said('Events', said_by=None))
    llm['reply']['contact_details'] = {'said_by': None}

    finish(note)

    lead.refresh_from_db()
    assert lead.industry == 'Events'
    assert 'AI added from voice note: industry.' in activity_for(note).details


# --- never overwrite; report a different value ----------------------------------------------

def test_a_value_on_the_lead_is_kept_and_a_different_one_is_reported(llm, conversation, lead):
    Lead.objects.filter(id=lead.id).update(company='Old Co', website='https://acme.com')
    llm['reply'] = reply(company=said('Acme Expos'), website=said('www.acme.com'), industry=said('Events'))

    finish(conversation)

    lead.refresh_from_db()
    assert (lead.company, lead.website, lead.industry) == ('Old Co', 'https://acme.com', 'Events')
    details = activity_for(conversation).details
    assert 'AI heard a different company: Acme Expos — check it.' in details
    assert 'different website' not in details  # same site, written differently
    assert fills(lead, outcome=ConversationLeadFill.Outcome.CONFLICT) == {('company', 'conflict')}


def test_two_recordings_that_disagree_keep_the_first_value(llm, member, lead):
    first, second = recording(member, lead), recording(member, lead)
    llm['reply'] = reply(industry=said('Events'))
    finish(first)
    llm['reply'] = reply(industry=said('Retail'))

    finish(second)
    finish(second)  # a re-run reports it once, not twice

    lead.refresh_from_db()
    assert lead.industry == 'Events'
    assert activity_for(second).details.count('AI heard a different industry: Retail — check it.') == 1
    assert ConversationLeadFill.objects.filter(conversation=second, outcome='conflict').count() == 1
    assert ConversationLeadFill.objects.get(conversation=first).outcome == 'filled'


def test_a_person_edit_after_the_ai_fill_is_never_changed(llm, member, conversation, lead):
    llm['reply'] = reply(industry=said('Events'))
    finish(conversation)
    Lead.objects.filter(id=lead.id).update(industry='Exhibitions')
    LeadActivity.objects.create(lead=lead, user=member.user, action='lead_updated', details='Updated',
                                changes={'industry': {'old': 'Events', 'new': 'Exhibitions'}})

    finish(conversation)

    lead.refresh_from_db()
    assert lead.industry == 'Exhibitions'
    assert 'AI heard a different industry: Events — check it.' in activity_for(conversation).details


def test_a_field_cleared_after_the_ai_filled_it_is_not_refilled_even_without_an_activity(llm, conversation, lead):
    llm['reply'] = reply(website=said('acme.com'))
    finish(conversation)
    Lead.objects.filter(id=lead.id).update(website='')  # e.g. a bulk edit that logs nothing

    finish(conversation)

    lead.refresh_from_db()
    assert lead.website == ''
    assert 'Not added: website (cleared after the AI filled it).' in activity_for(conversation).details


def test_new_interests_join_the_leads_list(llm, conversation, lead):
    Lead.objects.filter(id=lead.id).update(interested_in=['pricing'])
    llm['reply'] = reply(interested_in=said(['pricing', 'product_demo']))

    finish(conversation)

    lead.refresh_from_db()
    assert lead.interested_in == ['pricing', 'product_demo']
    assert 'interested in' in activity_for(conversation).details


def test_an_interest_a_person_removed_is_not_added_again(llm, conversation, lead):
    Lead.objects.filter(id=lead.id).update(interested_in=['pricing'])
    llm['reply'] = reply(interested_in=said(['product_demo']))
    finish(conversation)
    Lead.objects.filter(id=lead.id).update(interested_in=['pricing'])

    finish(conversation)

    lead.refresh_from_db()
    assert lead.interested_in == ['pricing']


def test_a_decision_maker_flag_alone_already_counts_as_the_role(llm, conversation, lead):
    Lead.objects.filter(id=lead.id).update(decision_maker=True)
    llm['reply'] = reply(decision_role=said('influencer'))

    finish(conversation)

    lead.refresh_from_db()
    assert (lead.decision_role, lead.decision_maker) == ('', True)
    assert 'AI heard a different decision role: influencer — check it.' in activity_for(conversation).details


def test_company_size_follows_a_headcount_the_lead_already_has(llm, conversation, lead):
    Lead.objects.filter(id=lead.id).update(employee_count=40)
    llm['reply'] = reply(employee_count=said(40))

    finish(conversation)

    lead.refresh_from_db()
    assert (lead.employee_count, lead.company_size) == (40, 'smb')


# --- what is not filled -----------------------------------------------------------------------

def test_what_the_ai_was_unsure_of_is_not_filled(llm, conversation, lead):
    llm['reply'] = reply(industry=said('Events', confidence=0.5), department=said('Sales', confidence=0.8))

    finish(conversation)

    lead.refresh_from_db()
    assert (lead.industry, lead.department) == ('', 'Sales')  # 0.8 is enough
    assert 'Not added: industry (AI was unsure).' in activity_for(conversation).details
    assert ('industry', 'skipped') in fills(lead)


def test_a_field_someone_other_than_the_visitor_said_is_not_filled(llm, conversation, lead):
    llm['reply'] = reply(industry=said('Events', said_by='Person 1'), department=said('Sales', said_by=None))

    finish(conversation)

    lead.refresh_from_db()
    assert (lead.industry, lead.department) == ('', '')
    assert 'Not added: industry (said by someone else), department (speaker unclear).' in \
        activity_for(conversation).details


def test_a_budget_in_rupees_stays_out_of_the_budget_field_and_goes_in_the_note(llm, conversation, lead):
    llm['reply'] = reply(budget_as_said='5 lakh rupees')

    finish(conversation)

    lead.refresh_from_db()
    assert lead.deal_budget_range is None
    note = LeadNote.objects.get(id=conversation.lead_note_id)
    assert 'Budget mentioned: 5 lakh rupees' in note.body.splitlines()


@pytest.mark.parametrize('tz', ['', 'Mars/Phobos'])
def test_no_follow_up_date_without_a_timezone(llm, member, lead, tz):
    """The event's timezone is the default UTC, which says nothing; an unknown name counts as none."""
    assert member.event.timezone == 'UTC'
    conversation = recording(member, lead, tz=tz)
    llm['reply'] = reply(next_follow_up_date=said(local_day(2).isoformat()))

    finish(conversation)

    lead.refresh_from_db()
    assert lead.next_follow_up_date is None
    assert 'next follow-up date (no timezone to read the date in)' in activity_for(conversation).details


def test_the_events_own_timezone_is_used_when_the_device_sent_none(llm, member, lead):
    member.event.timezone = 'Asia/Kolkata'
    member.event.save(update_fields=['timezone'])
    conversation = recording(member, lead, tz='')
    day = local_day(2)
    llm['reply'] = reply(next_follow_up_date=said(f'{day.isoformat()} 15:30'))

    finish(conversation)

    lead.refresh_from_db()
    assert lead.next_follow_up_date.astimezone(KOLKATA).strftime('%Y-%m-%d %H:%M') == f'{day.isoformat()} 15:30'


@pytest.mark.parametrize('value', [lambda: local_day(-2).isoformat(), lambda: local_day(400).isoformat(),
                                   lambda: 'next tuesday', lambda: f'{local_day(1).isoformat()} 25:00'])
def test_an_implausible_follow_up_date_is_not_filled(llm, conversation, lead, value):
    llm['reply'] = reply(next_follow_up_date=said(value()))

    finish(conversation)

    lead.refresh_from_db()
    assert lead.next_follow_up_date is None


def test_the_last_name_is_filled_only_when_the_first_name_matches(llm, member, lead):
    other = Lead.objects.create(workspace=member.workspace, event=member.event,
                                person=Person.objects.create(full_name='Booth'), first_name='Booth')
    conversation = recording(member, other)
    llm['reply'] = reply(first_name=said('Rahul'), last_name=said('Mehta'))

    finish(conversation)

    other.refresh_from_db()
    assert other.last_name == ''
    assert 'AI heard a different name: Rahul Mehta — check it.' in activity_for(conversation).details


def test_a_last_name_without_a_first_name_is_not_filled(llm, conversation, lead):
    llm['reply'] = reply(last_name=said('Mehta'))

    finish(conversation)

    lead.refresh_from_db()
    assert lead.last_name == ''
    assert 'last name (first name not heard to match the lead)' in activity_for(conversation).details


def test_a_whatsapp_number_another_lead_has_is_not_filled(llm, member, conversation, lead):
    other = Lead.objects.create(workspace=member.workspace, event=member.event, display_name='Priya Nair',
                                person=Person.objects.create(full_name='Priya'), first_name='Priya',
                                phone='98765 43210')
    llm['reply'] = reply(whatsapp_phone=said('+91 98765 43210'))

    finish(conversation)

    lead.refresh_from_db()
    assert lead.whatsapp_phone == ''
    assert f'Possible duplicate: WhatsApp number also on lead Priya Nair (#{other.slug}).' in \
        activity_for(conversation).details


def test_a_website_on_a_team_members_email_domain_blocks_the_details(llm, member, conversation, lead):
    domain = member.user.email.split('@')[1]
    llm['reply'] = reply(website=said(domain), industry=said('Events'))

    finish(conversation)

    lead.refresh_from_db()
    assert (lead.website, lead.industry) == ('', '')
    assert "Not added: contact details (they matched a team member's own details)." in \
        activity_for(conversation).details


# --- lead deleted, CRM ------------------------------------------------------------------------

def test_deleting_the_lead_removes_its_fill_rows_and_keeps_the_recording(llm, conversation, lead):
    llm['reply'] = reply(industry=said('Events'))
    finish(conversation)
    assert ConversationLeadFill.objects.filter(lead=lead).exists()

    lead.delete()

    conversation.refresh_from_db()
    assert conversation.lead_id is None
    assert not ConversationLeadFill.objects.exists()


def test_the_new_fields_are_not_pushed_to_a_crm(llm, monkeypatch, conversation, lead):
    from apps.integrations.services import credential_resolver, hubspot_service

    pushed = []
    monkeypatch.setattr(credential_resolver, 'resolve_hubspot_auth', lambda ws: SimpleNamespace())
    monkeypatch.setattr(hubspot_service, 'push_lead_to_hubspot', lambda i, lead: pushed.append(lead.id) or (True, ''))
    llm['reply'] = reply(industry=said('Events'), interested_in=said(['pricing']), employee_count=said(40))

    finish(conversation)

    lead.refresh_from_db()
    assert (lead.industry, lead.employee_count) == ('Events', 40)
    assert pushed == []
    assert LeadActivity.objects.filter(lead=lead, action=ACTIVITY_ACTION).count() == 1


def test_a_follow_up_day_the_staff_proposed_and_the_visitor_agreed_to_fills(llm, conversation, lead):
    """"Can I call you Monday?" - "Yes": the day is agreed by both sides, so it fills whoever said it."""
    day = local_day(5)
    llm['reply'] = reply(next_follow_up_date=said(day.isoformat(), said_by='Person 1'))

    finish(conversation)

    lead.refresh_from_db()
    assert lead.next_follow_up_date.astimezone(KOLKATA).date() == day


def test_a_follow_up_day_the_ai_was_unsure_of_still_does_not_fill(llm, conversation, lead):
    llm['reply'] = reply(next_follow_up_date=said(local_day(5).isoformat(), confidence=0.5, said_by='Person 1'))

    finish(conversation)

    lead.refresh_from_db()
    assert lead.next_follow_up_date is None
