"""The business card photographed against a conversation: presign, confirm, scan, and joining the lead's assets."""
from io import BytesIO

import pytest
from rest_framework.test import APIClient

from apps.attachments.models import Attachment
from apps.billing.entitlements import PlanGateError
from apps.conversations.models import Conversation
from apps.conversations.services import card_image
from apps.leads.models import Lead
from apps.leads.services import lead_card_scan_service as cards
from apps.leads.services.lead_ocr_service import LeadOcrService

pytestmark = pytest.mark.django_db

CARD = {
    'first_name': 'Priya', 'last_name': 'Raman', 'company': 'Acme Expos', 'job_title': 'CTO',
    'email': 'priya@acmeexpos.com', 'phone': '+919876543210',
}


class FakeS3:
    """Just the S3 calls the card code makes, over a dict."""

    def __init__(self):
        self.objects = {}

    def put_object(self, Bucket, Key, Body, ContentType):
        self.objects[Key] = (Body.read(), ContentType)

    def get_object(self, Bucket, Key):
        return {'Body': BytesIO(self.objects[Key][0])}

    def head_object(self, Bucket, Key):
        body, content_type = self.objects[Key]  # KeyError = "not found", like S3's 404
        return {'ContentLength': len(body), 'ContentType': content_type}

    def delete_object(self, Bucket, Key):
        self.objects.pop(Key, None)

    def generate_presigned_url(self, method, Params, ExpiresIn):
        return f'https://signed.example/{method}/{Params["Key"]}?expires={ExpiresIn}'


@pytest.fixture
def s3(monkeypatch):
    fake = FakeS3()
    monkeypatch.setattr(card_image, '_client', lambda: fake)
    monkeypatch.setattr(cards, 'get_s3_client', lambda: fake)
    monkeypatch.setattr(cards, '_s3_bucket', lambda: 'test-bucket')
    return fake


@pytest.fixture
def ocr(monkeypatch):
    """No real OCR and no billing; counts how often the card is actually read."""
    calls = []

    def extract(self, document_bytes, content_type='image/jpeg'):
        calls.append(content_type)
        return dict(CARD), 0.93, 'vision'

    monkeypatch.setattr(LeadOcrService, 'extract_from_bytes', extract)
    monkeypatch.setattr('apps.billing.services.credits.product.product_credits_primary', lambda: False)
    monkeypatch.setattr('apps.billing.entitlements.assert_quota', lambda *a, **k: None)
    monkeypatch.setattr('apps.billing.services.credits.product.charge_ocr_credits', lambda **k: None)
    return calls


@pytest.fixture
def conversation(member):
    return Conversation.objects.create(
        workspace=member.workspace, event=member.event, created_by=member.user, status=Conversation.Status.READY,
    )


def client_for(user):
    client = APIClient()
    client.force_authenticate(user=user)
    return client


def url(member, conversation, suffix):
    return f'/api/v1/{member.workspace.id}/conversations/{conversation.id}/{suffix}'


def upload(s3, conversation, content_type='image/jpeg', body=b'\xff\xd8card'):
    """What the phone does: presign, PUT to the link. Returns the key."""
    key = f'{card_image.key_prefix(conversation)}{len(s3.objects)}.jpg'
    s3.objects[key] = (body, content_type)
    return key


def confirm(member, conversation, key):
    return client_for(member.user).post(url(member, conversation, 'card-image/confirm/'), {'s3_key': key}, format='json')


def test_presign_gives_a_put_link_under_this_conversation(member, conversation, s3):
    response = client_for(member.user).post(
        url(member, conversation, 'card-image/presign/'), {'content_type': 'image/png', 'filename': 'c.png'}, format='json',
    )

    assert response.status_code == 200, response.json()
    data = response.json()
    assert data['s3_key'].startswith(f'mathiverse/{member.workspace.id}/conversation-cards/{conversation.id}/')
    assert data['s3_key'].endswith('.png')
    assert data['method'] == 'PUT' and data['content_type'] == 'image/png'
    assert '/put_object/' in data['upload_url']
    conversation.refresh_from_db()
    assert conversation.card_image_s3_key == ''  # nothing is kept until confirm


def test_presign_refuses_anything_but_jpeg_and_png(member, conversation, s3):
    response = client_for(member.user).post(
        url(member, conversation, 'card-image/presign/'), {'content_type': 'image/gif'}, format='json',
    )

    assert response.status_code == 400
    assert 'content_type' in response.json()


def test_confirm_keeps_the_upload(member, conversation, s3):
    key = upload(s3, conversation)

    response = confirm(member, conversation, key)

    assert response.status_code == 201, response.json()
    assert response.json() == {'uploaded': True, 'scanned': False, 'attached': False}
    conversation.refresh_from_db()
    assert (conversation.card_image_s3_key, conversation.card_image_content_type) == (key, 'image/jpeg')


@pytest.mark.parametrize('what', ['foreign_key', 'never_uploaded', 'traversal'])
def test_confirm_refuses_keys_it_cannot_trust(member, make_member, conversation, s3, what):
    other = Conversation.objects.create(workspace=member.workspace, created_by=member.user)
    key = {
        'foreign_key': upload(s3, other),  # a real object, but another conversation's
        'never_uploaded': f'{card_image.key_prefix(conversation)}nothing.jpg',
        'traversal': f'{card_image.key_prefix(conversation)}../{other.id}/x.jpg',
    }[what]

    response = confirm(member, conversation, key)

    assert response.status_code == 400
    conversation.refresh_from_db()
    assert conversation.card_image_s3_key == ''


@pytest.mark.parametrize('what', ['gif', 'empty', 'too_big'])
def test_confirm_refuses_and_removes_a_bad_object(member, conversation, s3, what):
    content_type, body = {
        'gif': ('image/gif', b'GIF'),
        'empty': ('image/jpeg', b''),
        'too_big': ('image/png', b'x' * (5 * 1024 * 1024 + 1)),
    }[what]
    key = upload(s3, conversation, content_type=content_type, body=body)

    assert confirm(member, conversation, key).status_code == 400
    assert key not in s3.objects


def test_a_second_card_replaces_the_first_and_clears_its_scan(member, conversation, s3, ocr):
    first = upload(s3, conversation)
    confirm(member, conversation, first)
    client_for(member.user).post(url(member, conversation, 'card-scan/'), {}, format='json')
    conversation.refresh_from_db()
    assert conversation.card_scan

    second = upload(s3, conversation, content_type='image/png')
    assert confirm(member, conversation, second).status_code == 201

    conversation.refresh_from_db()
    assert (conversation.card_image_s3_key, conversation.card_image_content_type) == (second, 'image/png')
    assert conversation.card_scan == {}
    assert first not in s3.objects


def test_get_signs_a_short_lived_link_and_never_the_public_url(member, conversation, s3):
    confirm(member, conversation, upload(s3, conversation))

    data = client_for(member.user).get(url(member, conversation, 'card-image/')).json()

    assert data['uploaded'] is True
    assert data['url'].startswith('https://signed.example/get_object/') and 'expires=3600' in data['url']
    assert data['url_expires_in'] == 3600
    assert client_for(member.user).get(url(member, conversation, 'card-image/')).json()['url'] != conversation.card_image_s3_key


def test_get_without_a_card(member, conversation, s3):
    data = client_for(member.user).get(url(member, conversation, 'card-image/')).json()

    assert data == {'uploaded': False, 'scanned': False, 'attached': False, 'url': None, 'url_expires_in': 3600}


def test_scan_reads_the_card_in_lead_form_names_and_saves_nothing_on_a_lead(member, conversation, s3, ocr):
    confirm(member, conversation, upload(s3, conversation))

    response = client_for(member.user).post(url(member, conversation, 'card-scan/'), {}, format='json')

    assert response.status_code == 200, response.json()
    data = response.json()
    assert data['cached'] is False and data['method'] == 'vision' and data['confidence'] == 0.93
    assert data['fields']['email'] == 'priya@acmeexpos.com'
    assert (data['fields']['first_name'], data['fields']['company']) == ('Priya', 'Acme Expos')
    assert 'source' not in data['fields']  # the lead's source is "conversation"
    assert 'ocr' not in data  # the lead form's names only
    assert not Lead.objects.filter(workspace=member.workspace).exists()
    conversation.refresh_from_db()
    assert conversation.card_scan['fields']['email'] == 'priya@acmeexpos.com'


def test_scanning_again_is_cached_and_not_charged_twice(member, conversation, s3, ocr):
    confirm(member, conversation, upload(s3, conversation))
    scan = lambda **body: client_for(member.user).post(url(member, conversation, 'card-scan/'), body, format='json').json()

    first, second = scan(), scan()
    assert (first['cached'], second['cached']) == (False, True)
    assert second['fields'] == first['fields']
    assert len(ocr) == 1

    assert scan(refresh=True)['cached'] is False
    assert len(ocr) == 2


def test_scan_before_any_upload_is_a_409(member, conversation, s3, ocr):
    response = client_for(member.user).post(url(member, conversation, 'card-scan/'), {}, format='json')

    assert response.status_code == 409
    assert ocr == []


def test_scan_stops_at_the_plan_limit_without_reading_the_card(member, conversation, s3, ocr, monkeypatch):
    confirm(member, conversation, upload(s3, conversation))

    def deny(*args, **kwargs):
        raise PlanGateError('quota_exceeded', 'No card scans left on this plan.')

    monkeypatch.setattr('apps.billing.entitlements.assert_quota', deny)

    response = client_for(member.user).post(url(member, conversation, 'card-scan/'), {}, format='json')

    assert response.status_code == 403
    assert ocr == []
    conversation.refresh_from_db()
    assert conversation.card_scan == {}


def test_linking_a_lead_copies_the_card_into_its_business_cards(member, make_lead, conversation, s3):
    key = upload(s3, conversation, body=b'\xff\xd8the-card')
    confirm(member, conversation, key)
    lead = make_lead(member.workspace, member.event)

    response = client_for(member.user).patch(url(member, conversation, 'lead/'), {'lead_id': str(lead.id)}, format='json')

    assert response.status_code == 200, response.json()
    assert response.json()['card_image'] == {'uploaded': True, 'scanned': False, 'attached': True}
    attachment = Attachment.objects.get(module='lead', module_id=str(lead.id))
    assert attachment.lead_asset_group.name == 'Business cards'
    assert attachment.s3_key.startswith(f'mathiverse/{member.workspace.id}/lead/{lead.id}/')
    assert s3.objects[attachment.s3_key][0] == b'\xff\xd8the-card'  # the lead has its own copy
    assert key in s3.objects  # the conversation keeps its own


def test_creating_a_lead_from_the_conversation_copies_the_card_too(member, conversation, s3):
    confirm(member, conversation, upload(s3, conversation))

    response = client_for(member.user).post(
        f'/api/v1/{member.workspace.id}/leads/',
        {'source': 'conversation', 'source_id': str(conversation.id), 'first_name': 'Priya', 'last_name': 'Raman',
         'email': 'priya@acmeexpos.com', 'company': 'Acme Expos'},
        format='json',
    )

    assert response.status_code == 201, response.json()
    assert Attachment.objects.filter(module='lead', module_id=response.json()['id'], lead_asset_group__name='Business cards').count() == 1


def test_a_card_confirmed_after_the_lead_is_linked_joins_it_at_once(member, make_lead, conversation, s3):
    lead = make_lead(member.workspace, member.event)
    conversation.lead = lead
    conversation.save()

    response = confirm(member, conversation, upload(s3, conversation))

    assert response.json() == {'uploaded': True, 'scanned': False, 'attached': True}
    assert Attachment.objects.filter(module='lead', module_id=str(lead.id)).count() == 1


def test_the_card_is_copied_once_per_link(member, make_lead, conversation, s3):
    confirm(member, conversation, upload(s3, conversation))
    lead = make_lead(member.workspace, member.event)
    client_for(member.user).patch(url(member, conversation, 'lead/'), {'lead_id': str(lead.id)}, format='json')
    conversation.refresh_from_db()

    assert card_image.attach_to_lead(conversation, lead) is None  # already there
    assert Attachment.objects.filter(module='lead', module_id=str(lead.id)).count() == 1


def test_a_failed_copy_never_undoes_the_link(member, make_lead, conversation, s3, monkeypatch):
    confirm(member, conversation, upload(s3, conversation))
    lead = make_lead(member.workspace, member.event)

    def broken(**kwargs):
        raise RuntimeError('S3 is down')

    monkeypatch.setattr(cards, 'attach_card_image_to_lead', lambda *a, **k: broken())

    response = client_for(member.user).patch(url(member, conversation, 'lead/'), {'lead_id': str(lead.id)}, format='json')

    assert response.status_code == 200, response.json()
    conversation.refresh_from_db()
    assert conversation.lead_id == lead.id
    assert conversation.card_attachment_id is None  # the next link or confirm tries again
    assert not Attachment.objects.filter(module='lead', module_id=str(lead.id)).exists()


def test_no_card_means_linking_is_unchanged(member, make_lead, conversation, s3):
    lead = make_lead(member.workspace, member.event)

    response = client_for(member.user).patch(url(member, conversation, 'lead/'), {'lead_id': str(lead.id)}, format='json')

    assert response.status_code == 200
    assert response.json()['card_image'] == {'uploaded': False, 'scanned': False, 'attached': False}
    assert not Attachment.objects.filter(module='lead', module_id=str(lead.id)).exists()


def test_create_lead_form_carries_the_card_and_matches_on_its_email(member, make_lead, conversation, s3, ocr):
    existing = make_lead(member.workspace, member.event)
    existing.email = 'priya@acmeexpos.com'
    existing.save()
    form_url = url(member, conversation, 'create-lead/')
    assert client_for(member.user).get(form_url).json()['card_fields'] is None

    confirm(member, conversation, upload(s3, conversation))
    client_for(member.user).post(url(member, conversation, 'card-scan/'), {}, format='json')
    data = client_for(member.user).get(form_url).json()

    assert data['card_fields']['email'] == 'priya@acmeexpos.com'
    assert [match['id'] for match in data['possible_matches']] == [str(existing.id)]  # the visitor never said it aloud
    assert data['email'] == ''  # the voice values are untouched; the phone compares the two


def test_deleting_the_conversation_removes_its_staging_card_but_not_the_leads_copy(member, make_lead, conversation, s3):
    key = upload(s3, conversation)
    confirm(member, conversation, key)
    lead = make_lead(member.workspace, member.event)
    client_for(member.user).patch(url(member, conversation, 'lead/'), {'lead_id': str(lead.id)}, format='json')
    lead_copy = Attachment.objects.get(module='lead', module_id=str(lead.id)).s3_key

    response = client_for(member.user).delete(url(member, conversation, ''))

    assert response.status_code == 204
    assert key not in s3.objects
    assert lead_copy in s3.objects


def test_another_workspace_cannot_touch_the_card(member, make_member, conversation, s3):
    other = make_member()

    for method, suffix in [('get', 'card-image/'), ('post', 'card-image/presign/'), ('post', 'card-scan/')]:
        response = getattr(client_for(other.user), method)(
            f'/api/v1/{other.workspace.id}/conversations/{conversation.id}/{suffix}', {'content_type': 'image/png'}, format='json',
        ) if method == 'post' else client_for(other.user).get(
            f'/api/v1/{other.workspace.id}/conversations/{conversation.id}/{suffix}',
        )
        assert response.status_code == 404, (suffix, response.status_code)


# --- the form's merged values: the card wins for what it prints, no phone or email is lost ---

from apps.conversations.services.lead_create import merged_fields  # noqa: E402


def test_the_card_wins_for_printed_fields_and_spoken_extras_are_kept():
    voice = {
        'first_name': 'Priya', 'company': 'Acme', 'job_title': '', 'email': 'priya.personal@gmail.com',
        'phone': '98765 00000', 'additional_emails': [], 'additional_phones': [{'value': '044 2222 3333', 'type': 'unknown', 'label': ''}],
        'next_follow_up_date': '2026-11-16T09:00:00+05:30', 'interested_in': ['badges'],
    }
    card = {
        'first_name': 'Priya', 'last_name': 'Raman', 'company': 'Acme Expos Pvt Ltd', 'job_title': 'CTO',
        'email': 'priya@acmeexpos.com', 'phone': '+91 98765 43210', 'website': '',
        'additional_emails': [], 'additional_phones': [{'value': '+91 98765 00000', 'type': 'mobile', 'label': ''}],
    }

    merged = merged_fields(voice, card)

    assert (merged['company'], merged['job_title'], merged['last_name']) == ('Acme Expos Pvt Ltd', 'CTO', 'Raman')
    assert (merged['email'], merged['phone']) == ('priya@acmeexpos.com', '+91 98765 43210')
    assert [item['value'] for item in merged['additional_emails']] == ['priya.personal@gmail.com']
    # the spoken mobile and the card's second number are the same one (+91 or not): listed once
    assert [item['value'] for item in merged['additional_phones']] == ['98765 00000', '044 2222 3333']
    assert merged['next_follow_up_date'] == '2026-11-16T09:00:00+05:30' and merged['interested_in'] == ['badges']


def test_a_number_said_aloud_that_is_the_cards_own_is_not_repeated():
    merged = merged_fields({'phone': '9876543210', 'email': 'P@Acme.com'}, {'phone': '+919876543210', 'email': 'p@acme.com'})

    assert (merged['additional_phones'], merged['additional_emails']) == ([], [])


def test_the_create_lead_form_gives_merged_values_once_the_card_is_scanned(member, conversation, s3, ocr):
    form_url = url(member, conversation, 'create-lead/')
    assert client_for(member.user).get(form_url).json()['merged_fields'] is None

    confirm(member, conversation, upload(s3, conversation))
    client_for(member.user).post(url(member, conversation, 'card-scan/'), {}, format='json')
    merged = client_for(member.user).get(form_url).json()['merged_fields']

    assert (merged['email'], merged['company']) == ('priya@acmeexpos.com', 'Acme Expos')
