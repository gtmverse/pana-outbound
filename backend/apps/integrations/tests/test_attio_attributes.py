"""Tests for Attio custom attribute provisioning and the values we map to it."""

from datetime import datetime, timedelta, timezone as dt_timezone
from unittest.mock import MagicMock, patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from django.utils import timezone

from apps.events.models import Event
from apps.integrations.models import AuthType, Connection, ConnectionStatus
from apps.integrations.services import attio_attributes, attio_service
from apps.leads.models import Lead, LeadNote, Person
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()

# Logical key -> the slug that attribute really has in Attio. They are not the
# same for every attribute: the follow-up one moved slug when it became a
# timestamp, so fixtures must go through this rather than assume key == slug.
SLUG_MAP = {spec["key"]: spec["api_slug"] for spec in attio_attributes.ATTRIBUTE_SPECS}
ALL_SLUGS = list(SLUG_MAP.values())

ALL_TITLES = [
    "Lead Source",
    "Event Name",
    "Event Lead Interest Level",
    "Event Lead Tags",
    "Event Notes",
    "Next Follow-up Date",
    "Pana Lead URL",
]


def _json_response(payload, status_code=200):
    resp = MagicMock()
    resp.status_code = status_code
    resp.json.return_value = payload
    resp.text = ""
    return resp


def _attribute(slug, title, attr_type="text"):
    return {
        "id": {"attribute_id": f"attr-{slug}"},
        "api_slug": slug,
        "title": title,
        "type": attr_type,
    }


def _echo_created_attribute(url, **kw):
    """Stand in for Attio: a create returns the attribute we asked for."""
    if url.endswith("/attributes"):
        data = kw["json"]["data"]
        return _json_response({"data": _attribute(data["api_slug"], data["title"], data["type"])})
    return _json_response({"data": {}})


class AttioAttributeProvisioningTests(TestCase):
    """ensure_people_attributes creates what is missing and reuses what is not."""

    def test_creates_all_attributes_on_empty_workspace(self):
        with patch.object(attio_attributes.requests, "get") as mock_get, patch.object(
            attio_attributes.requests, "post"
        ) as mock_post:
            # No custom attributes exist yet; no select options exist yet.
            mock_get.return_value = _json_response({"data": []})
            mock_post.side_effect = _echo_created_attribute

            result = attio_attributes.ensure_people_attributes("token")

        self.assertEqual(result["created"], ALL_TITLES)
        self.assertEqual(result["reused"], [])
        self.assertEqual(result["archived"], [])
        self.assertEqual(result["errors"], [])
        self.assertEqual(
            result["slug_map"],
            {
                "lead_source": "lead_source",
                "event_name": "event_name",
                "event_lead_interest_level": "event_lead_interest_level",
                "event_lead_tags": "event_lead_tags",
                "event_conversation_notes": "event_notes",
                "next_follow_up_date": "next_follow_up_at",
                "pana_lead_url": "pana_lead_url",
            },
        )

        created_bodies = [
            kw["json"]["data"]
            for url, kw in ((c.args[0], c.kwargs) for c in mock_post.call_args_list)
            if url.endswith("/attributes")
        ]
        by_title = {body["title"]: body for body in created_bodies}
        self.assertEqual(by_title["Lead Source"]["type"], "text")
        self.assertEqual(by_title["Event Name"]["type"], "text")
        self.assertEqual(by_title["Event Lead Interest Level"]["type"], "select")
        self.assertEqual(by_title["Event Lead Tags"]["type"], "select")
        self.assertTrue(by_title["Event Lead Tags"]["is_multiselect"])
        self.assertEqual(by_title["Event Notes"]["type"], "text")
        self.assertEqual(by_title["Next Follow-up Date"]["type"], "timestamp")
        self.assertEqual(by_title["Pana Lead URL"]["type"], "text")
        # Only ours - nothing else is provisioned.
        self.assertEqual(sorted(by_title), sorted(ALL_TITLES))

    def test_creates_predefined_select_options(self):
        with patch.object(attio_attributes.requests, "get") as mock_get, patch.object(
            attio_attributes.requests, "post"
        ) as mock_post:
            mock_get.return_value = _json_response({"data": []})
            mock_post.side_effect = _echo_created_attribute

            attio_attributes.ensure_people_attributes("token")

        option_titles: dict[str, list[str]] = {}
        for call in mock_post.call_args_list:
            url = call.args[0]
            if url.endswith("/options"):
                ref = url.rsplit("/attributes/", 1)[1].split("/")[0]
                option_titles.setdefault(ref, []).append(call.kwargs["json"]["data"]["title"])

        self.assertEqual(
            option_titles["attr-event_lead_interest_level"], ["Cold", "Warm", "Hot"]
        )
        self.assertEqual(
            option_titles["attr-event_lead_tags"],
            [
                "Exhibitor",
                "Sponsor",
                "Investor",
                "Partner",
                "High Priority",
                "Decision Maker",
                "Urgent",
                "VIP",
            ],
        )
        # Text and date attributes get no options.
        self.assertNotIn("attr-lead_source", option_titles)
        self.assertNotIn("attr-event_name", option_titles)
        self.assertNotIn("attr-next_follow_up_at", option_titles)
        self.assertNotIn("attr-pana_lead_url", option_titles)

    def test_reconnect_reuses_existing_attributes_and_options(self):
        existing = [
            _attribute("lead_source", "Lead Source"),
            _attribute("event_name", "Event Name"),
            _attribute("event_lead_interest_level", "Event Lead Interest Level", "select"),
            _attribute("event_lead_tags", "Event Lead Tags", "select"),
            _attribute("event_conversation_notes", "Event Conversation Notes"),
            _attribute("next_follow_up_at", "Next Follow-up Date", "timestamp"),
            _attribute("pana_lead_url", "Pana Lead URL"),
        ]
        options_by_ref = {
            "attr-event_lead_interest_level": attio_attributes.INTEREST_LEVEL_OPTIONS,
            "attr-event_lead_tags": attio_attributes.LEAD_TAG_OPTIONS,
        }

        def fake_get(url, **kw):
            if url.endswith("/options"):
                ref = url.rsplit("/attributes/", 1)[1].split("/")[0]
                titles = options_by_ref.get(ref, [])
                return _json_response({"data": [{"title": t} for t in titles]})
            return _json_response({"data": existing})

        with patch.object(attio_attributes.requests, "get", side_effect=fake_get), patch.object(
            attio_attributes.requests, "post"
        ) as mock_post, patch.object(attio_attributes.requests, "patch") as mock_patch:
            result = attio_attributes.ensure_people_attributes("token")

        self.assertEqual(result["reused"], ALL_TITLES)
        self.assertEqual(result["created"], [])
        self.assertEqual(result["errors"], [])
        mock_post.assert_not_called()
        mock_patch.assert_not_called()

    def test_existing_attribute_matched_by_title_keeps_its_slug(self):
        existing = [_attribute("event_lead_tags_2", "Event Lead Tags", "select")]

        def fake_get(url, **kw):
            if url.endswith("/options"):
                return _json_response(
                    {"data": [{"title": t} for t in attio_attributes.LEAD_TAG_OPTIONS]}
                )
            return _json_response({"data": existing})

        with patch.object(attio_attributes.requests, "get", side_effect=fake_get), patch.object(
            attio_attributes.requests, "post"
        ) as mock_post:
            mock_post.side_effect = _echo_created_attribute
            result = attio_attributes.ensure_people_attributes("token")

        self.assertIn("Event Lead Tags", result["reused"])
        self.assertEqual(result["slug_map"]["event_lead_tags"], "event_lead_tags_2")
        created_titles = [
            c.kwargs["json"]["data"]["title"]
            for c in mock_post.call_args_list
            if c.args[0].endswith("/attributes")
        ]
        self.assertNotIn("Event Lead Tags", created_titles)

    def test_missing_option_is_added_to_existing_select(self):
        existing = [_attribute("event_lead_interest_level", "Event Lead Interest Level", "select")]

        def fake_get(url, **kw):
            if url.endswith("/options"):
                return _json_response({"data": [{"title": "Cold"}]})
            return _json_response({"data": existing})

        with patch.object(attio_attributes.requests, "get", side_effect=fake_get), patch.object(
            attio_attributes.requests, "post"
        ) as mock_post:
            mock_post.side_effect = _echo_created_attribute
            attio_attributes.ensure_people_attributes("token")

        added = [
            c.kwargs["json"]["data"]["title"]
            for c in mock_post.call_args_list
            if c.args[0] == (
                f"{attio_attributes.ATTIO_API_BASE}"
                "/objects/people/attributes/attr-event_lead_interest_level/options"
            )
        ]
        self.assertEqual(added, ["Warm", "Hot"])


class AttioLegacyAttributeRemovalTests(TestCase):
    """The attributes an earlier version created are archived on connect."""

    def _provision_against(self, existing):
        def fake_get(url, **kw):
            if url.endswith("/options"):
                return _json_response({"data": []})
            return _json_response({"data": existing})

        with patch.object(attio_attributes.requests, "get", side_effect=fake_get), patch.object(
            attio_attributes.requests, "post"
        ) as mock_post, patch.object(attio_attributes.requests, "patch") as mock_patch:
            mock_post.side_effect = _echo_created_attribute
            mock_patch.return_value = _json_response({"data": {}})
            result = attio_attributes.ensure_people_attributes("token")
        return result, mock_patch

    def test_archives_old_attributes_and_keeps_event_name(self):
        existing = [
            _attribute("lead_status", "Lead Status", "select"),
            _attribute("lead_tag", "Lead Tag", "select"),
            _attribute("lead_notes", "Lead Notes"),
            _attribute("event_source", "Event Source"),
            _attribute("event_name", "Event Name"),
            _attribute("job_title", "Job title"),
        ]

        result, mock_patch = self._provision_against(existing)

        self.assertEqual(
            result["archived"], ["Lead Status", "Lead Tag", "Lead Notes", "Event Source"]
        )
        archived_urls = [c.args[0] for c in mock_patch.call_args_list]
        self.assertEqual(
            archived_urls,
            [
                f"{attio_attributes.ATTIO_API_BASE}/objects/people/attributes/attr-{slug}"
                for slug in ["lead_status", "lead_tag", "lead_notes", "event_source"]
            ],
        )
        for call in mock_patch.call_args_list:
            self.assertEqual(call.kwargs["json"], {"data": {"is_archived": True}})

        # Event Name is one of ours, and a stock Attio attribute is untouched.
        self.assertIn("Event Name", result["reused"])
        self.assertNotIn("Event Name", result["archived"])
        self.assertNotIn("Job title", result["archived"])

    def test_archives_the_date_typed_follow_up_attribute(self):
        """Attio cannot change an attribute's type, so the date-typed
        "Next Follow-up Date" is retired and a timestamp one takes its place -
        even though both carry the same title."""
        existing = [_attribute("next_follow_up_date", "Next Follow-up Date", "date")]

        result, mock_patch = self._provision_against(existing)

        self.assertEqual(result["archived"], ["Next Follow-up Date"])
        self.assertEqual(
            mock_patch.call_args.args[0],
            f"{attio_attributes.ATTIO_API_BASE}/objects/people/attributes/attr-next_follow_up_date",
        )
        # ... and the replacement is created as a timestamp under its own slug.
        self.assertIn("Next Follow-up Date", result["created"])
        self.assertEqual(result["slug_map"]["next_follow_up_date"], "next_follow_up_at")

    def test_archived_attribute_is_never_reused_by_title(self):
        archived = _attribute("next_follow_up_date", "Next Follow-up Date", "date")
        archived["is_archived"] = True

        result, _ = self._provision_against([archived])

        self.assertEqual(result["slug_map"]["next_follow_up_date"], "next_follow_up_at")
        self.assertIn("Next Follow-up Date", result["created"])

    def test_archives_old_attribute_matched_by_title(self):
        existing = [_attribute("lead_status_1", "Lead Status", "select")]

        result, mock_patch = self._provision_against(existing)

        self.assertEqual(result["archived"], ["Lead Status"])
        self.assertEqual(
            mock_patch.call_args.args[0],
            f"{attio_attributes.ATTIO_API_BASE}/objects/people/attributes/attr-lead_status_1",
        )

    def test_already_archived_attribute_is_left_alone(self):
        attribute = _attribute("lead_status", "Lead Status", "select")
        attribute["is_archived"] = True

        result, mock_patch = self._provision_against([attribute])

        self.assertEqual(result["archived"], [])
        mock_patch.assert_not_called()

    def test_archive_failure_is_reported_and_does_not_stop_provisioning(self):
        def fake_get(url, **kw):
            if url.endswith("/options"):
                return _json_response({"data": []})
            return _json_response({"data": [_attribute("lead_status", "Lead Status", "select")]})

        with patch.object(attio_attributes.requests, "get", side_effect=fake_get), patch.object(
            attio_attributes.requests, "post"
        ) as mock_post, patch.object(attio_attributes.requests, "patch") as mock_patch:
            mock_post.side_effect = _echo_created_attribute
            mock_patch.return_value = _json_response({"data": {}}, status_code=403)
            result = attio_attributes.ensure_people_attributes("token")

        self.assertEqual(result["archived"], [])
        self.assertTrue(any("Lead Status" in err for err in result["errors"]))
        self.assertEqual(result["created"], ALL_TITLES)


class AttioAttributeValueTests(TestCase):
    """The provisioned attributes carry the lead's real values in both directions."""

    def setUp(self):
        self.user = User.objects.create_user(email='attio-attrs@test.com', password='secret123')
        self.workspace = Workspace.objects.create(name='Attrs WS')
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, is_active=True
        )
        self.connection = Connection.objects.create(
            workspace=self.workspace,
            provider_key='attio',
            auth_type=AuthType.OAUTH2,
            status=ConnectionStatus.CONNECTED,
            credentials={'access_token': 'token', 'refresh_token': 'refresh'},
            config={
                attio_attributes.CONFIG_SLUG_MAP_KEY: dict(SLUG_MAP)
            },
            expires_at=timezone.now() + timedelta(hours=1),
            created_by=self.user,
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            name='Pana Summit 2026',
            owner=self.user,
            start_date='2026-06-01',
            end_date='2026-06-02',
        )
        self.person = Person.objects.create(
            primary_email='sharath@mathiverse.com', full_name='Sharath'
        )

    def _lead(self, **kwargs):
        defaults = dict(
            workspace=self.workspace,
            person=self.person,
            event=self.event,
            event_name=self.event.name,
            email='sharath@mathiverse.com',
            first_name='Sharath',
            display_name='Sharath',
        )
        defaults.update(kwargs)
        return Lead.objects.create(**defaults)

    def _push(self, lead, extra_attributes=()):
        available = ['name', 'email_addresses'] + ALL_SLUGS + list(extra_attributes)
        with patch.object(attio_service, 'get_valid_access_token', return_value=('token', None)), patch.object(
            attio_service.requests, 'put'
        ) as mock_put:
            mock_put.return_value = _json_response({"data": {"id": {"record_id": "rec-1"}}})
            ok, err = attio_service.push_lead_to_attio(
                self.connection, lead, available_attributes=available
            )
        self.assertTrue(ok, err)
        return mock_put.call_args.kwargs['json']['data']['values']

    def test_push_sends_live_lead_values(self):
        lead = self._lead(
            event_interest_level='hot',
            decision_maker=True,
            tags=['VIP', 'Sponsor', 'Not A Pana Tag'],
            next_follow_up_date=timezone.make_aware(datetime(2026, 7, 1, 9, 30)),
        )
        start = timezone.now()
        first = LeadNote.objects.create(lead=lead, body='Met at booth 4, wants a demo.')
        LeadNote.objects.filter(pk=first.pk).update(created_at=start)
        second = LeadNote.objects.create(lead=lead, body='Sending pricing on Monday.')
        LeadNote.objects.filter(pk=second.pk).update(created_at=start + timedelta(minutes=1))

        values = self._push(lead)

        self.assertEqual(values['lead_source'], [{'value': 'Pana Outbound'}])
        self.assertEqual(values['event_name'], [{'value': 'Pana Summit 2026'}])
        self.assertEqual(values['event_lead_interest_level'], [{'option': 'Hot'}])
        self.assertEqual(
            values['event_lead_tags'],
            [{'option': 'Sponsor'}, {'option': 'Decision Maker'}, {'option': 'VIP'}],
        )
        self.assertEqual(
            values['event_notes'],
            [{'value': 'Sending pricing on Monday.'}],
        )
        self.assertEqual(
            values['next_follow_up_at'], [{'value': '2026-07-01T09:30:00Z'}]
        )

    def test_push_sends_only_the_latest_note(self):
        lead = self._lead()
        start = timezone.now()
        for number in range(1, 5):
            note = LeadNote.objects.create(lead=lead, body=f'Note number {number}')
            LeadNote.objects.filter(pk=note.pk).update(created_at=start + timedelta(minutes=number))

        values = self._push(lead)
        self.assertEqual(values['event_notes'], [{'value': 'Note number 4'}])

        fifth = LeadNote.objects.create(lead=lead, body='Note number 5')
        LeadNote.objects.filter(pk=fifth.pk).update(created_at=start + timedelta(minutes=5))

        values = self._push(lead)
        self.assertEqual(values['event_notes'], [{'value': 'Note number 5'}])

    def test_push_skips_a_latest_note_with_no_text(self):
        lead = self._lead()
        start = timezone.now()
        written = LeadNote.objects.create(lead=lead, body='Wants a demo.')
        LeadNote.objects.filter(pk=written.pk).update(created_at=start)
        mention_only = LeadNote.objects.create(lead=lead, body='')
        LeadNote.objects.filter(pk=mention_only.pk).update(created_at=start + timedelta(minutes=1))

        values = self._push(lead)
        self.assertEqual(values['event_notes'], [{'value': 'Wants a demo.'}])

    @override_settings(FRONTEND_URL="https://app.pana.test")
    def test_push_sends_the_pana_lead_url(self):
        lead = self._lead()
        values = self._push(lead)

        self.assertEqual(
            values['pana_lead_url'],
            [{'value': f"https://app.pana.test/events/{self.workspace.id}/leads/{lead.slug or lead.id}"}],
        )

    @override_settings(FRONTEND_URL="", APP_DOMAIN="")
    def test_push_omits_the_pana_lead_url_without_an_app_url(self):
        values = self._push(self._lead())
        self.assertNotIn('pana_lead_url', values)

    def test_push_sends_linkedin_to_the_builtin_attribute(self):
        lead = self._lead(linkedin_url='https://linkedin.com/in/sharath')
        values = self._push(lead, extra_attributes=['linkedin'])

        self.assertEqual(values['linkedin'], [{'value': 'https://linkedin.com/in/sharath'}])

    def test_push_skips_linkedin_when_the_workspace_lacks_the_attribute(self):
        lead = self._lead(linkedin_url='https://linkedin.com/in/sharath')
        values = self._push(lead)

        self.assertNotIn('linkedin', values)

    def test_push_sends_no_attributes_beyond_ours(self):
        lead = self._lead(event_interest_level='cold')
        values = self._push(lead)

        ours = set(ALL_SLUGS)
        stock = {'name', 'email_addresses'}
        self.assertEqual(set(values) - stock - ours, set())
        # Retired attributes are never written to again.
        for slug in attio_attributes.LEGACY_ATTRIBUTE_SLUGS:
            self.assertNotIn(slug, values)

    def test_push_omits_attributes_the_lead_has_no_value_for(self):
        lead = self._lead(tags=[])
        values = self._push(lead)

        self.assertEqual(values['lead_source'], [{'value': 'Pana Outbound'}])
        self.assertNotIn('event_lead_interest_level', values)
        self.assertNotIn('event_lead_tags', values)
        self.assertNotIn('event_notes', values)
        self.assertNotIn('next_follow_up_at', values)

    def test_bulk_push_sends_the_same_attributes_for_every_lead(self):
        first = self._lead(event_interest_level='warm', tags=['Investor'])
        second = self._lead(
            email='asha@mathiverse.com',
            first_name='Asha',
            display_name='Asha',
            event_interest_level='cold',
            tags=['Urgent'],
        )

        with patch.object(attio_service, 'get_valid_access_token', return_value=('token', None)), patch.object(
            attio_service, 'get_people_attributes',
            return_value=['name', 'email_addresses'] + ALL_SLUGS,
        ), patch.object(
            attio_service, 'resolve_attio_auth', create=True, return_value=self.connection
        ), patch(
            'apps.integrations.services.credential_resolver.resolve_attio_auth',
            return_value=self.connection,
        ), patch.object(attio_service.requests, 'put') as mock_put:
            mock_put.return_value = _json_response({"data": {"id": {"record_id": "rec-bulk"}}})
            result = attio_service.push_leads_to_attio(
                self.workspace.id, [str(first.id), str(second.id)], user=self.user
            )

        self.assertEqual(result['pushed'], 2)
        pushed_values = [c.kwargs['json']['data']['values'] for c in mock_put.call_args_list]
        self.assertEqual(pushed_values[0]['event_lead_interest_level'], [{'option': 'Warm'}])
        self.assertEqual(pushed_values[0]['event_lead_tags'], [{'option': 'Investor'}])
        self.assertEqual(pushed_values[1]['event_lead_interest_level'], [{'option': 'Cold'}])
        self.assertEqual(pushed_values[1]['event_lead_tags'], [{'option': 'Urgent'}])
        for values in pushed_values:
            self.assertEqual(values['lead_source'], [{'value': 'Pana Outbound'}])
            self.assertEqual(values['event_name'], [{'value': 'Pana Summit 2026'}])

    def test_sync_reads_custom_attributes_back_onto_the_lead(self):
        record = {
            "id": {"record_id": "attio-rec-77"},
            "values": {
                "email_addresses": [{"email_address": "sharath@mathiverse.com"}],
                "name": [{"first_name": "Sharath", "last_name": "", "full_name": "Sharath"}],
                "lead_source": [{"value": "Pana Outbound"}],
                "event_lead_interest_level": [{"option": {"title": "Warm"}}],
                "event_lead_tags": [
                    {"option": {"title": "VIP"}},
                    {"option": {"title": "Decision Maker"}},
                ],
                "event_notes": [{"value": "Follow up after the keynote."}],
                "next_follow_up_at": [{"value": "2026-07-01T09:30:00Z"}],
                "linkedin": [{"value": "https://linkedin.com/in/sharath"}],
                # Outbound only: never read back onto the lead.
                "pana_lead_url": [{"value": "https://elsewhere.test/leads/1"}],
            },
        }

        with patch.object(attio_service, 'get_valid_access_token', return_value=('token', None)), patch.object(
            attio_service.requests, 'post'
        ) as mock_post:
            mock_post.return_value = _json_response({"data": [record]})
            result = attio_service.sync_contacts_to_leads(
                self.workspace.id, self.event.id, self.user
            )

        self.assertEqual(result['created'], 1)
        lead = Lead.objects.get(workspace=self.workspace, matched_crm_id='attio-rec-77')
        self.assertEqual(lead.linkedin_url, 'https://linkedin.com/in/sharath')
        self.assertEqual(lead.event_interest_level, 'warm')
        self.assertEqual(lead.tags, ['Decision Maker', 'VIP'])
        self.assertTrue(lead.decision_maker)
        self.assertEqual(lead.decision_role, 'decision_maker')
        self.assertEqual(lead.notes, 'Follow up after the keynote.')
        self.assertEqual(
            list(lead.lead_notes.values_list('body', flat=True)),
            ['Follow up after the keynote.'],
        )
        self.assertEqual(
            lead.next_follow_up_date.astimezone(dt_timezone.utc).isoformat(),
            '2026-07-01T09:30:00+00:00',
        )

    def _notes_lead(self, *bodies):
        lead = self._lead()
        # In the past, so a note the sync adds "now" is the newest one.
        start = timezone.now() - timedelta(hours=1)
        for minute, body in enumerate(bodies):
            note = LeadNote.objects.create(lead=lead, body=body)
            LeadNote.objects.filter(pk=note.pk).update(created_at=start + timedelta(minutes=minute))
        return lead

    def _thread(self, lead):
        return list(lead.lead_notes.order_by('created_at').values_list('body', flat=True))

    def test_inbound_note_edited_in_attio_joins_the_thread(self):
        lead = self._notes_lead('note-1', 'note-2')
        custom = {attio_attributes.EVENT_CONVERSATION_NOTES: 'note-3'}

        attio_attributes.apply_custom_values_to_lead(lead, custom)
        self.assertEqual(self._thread(lead), ['note-1', 'note-2', 'note-3'])

        # It is now the latest note, so it is what the next push sends...
        self.assertEqual(attio_attributes.conversation_notes_for(lead), 'note-3')
        # ...and syncing the same value again adds nothing.
        attio_attributes.apply_custom_values_to_lead(lead, custom)
        self.assertEqual(self._thread(lead), ['note-1', 'note-2', 'note-3'])

    def test_inbound_note_matching_the_latest_note_is_left_alone(self):
        lead = self._notes_lead('note-1', 'note-2')
        changed = attio_attributes.apply_custom_values_to_lead(
            lead, {attio_attributes.EVENT_CONVERSATION_NOTES: 'note-2'}
        )
        self.assertEqual(self._thread(lead), ['note-1', 'note-2'])
        self.assertNotIn('notes', changed)

    def test_inbound_note_in_the_old_numbered_format_is_left_alone(self):
        lead = self._notes_lead('note-1', 'note-2')
        attio_attributes.apply_custom_values_to_lead(
            lead, {attio_attributes.EVENT_CONVERSATION_NOTES: 'Note1: note-1\nNote2: note-2'}
        )
        self.assertEqual(self._thread(lead), ['note-1', 'note-2'])

    def test_inbound_tags_are_stored_with_the_workspace_tag_colour(self):
        from apps.tags.models import Tag

        vip = Tag.objects.create(title='VIP', color='#8B5CF6', is_system_default=True)
        Tag.objects.create(title='High Priority', color='#000000', is_system_default=True)
        mine = Tag.objects.create(title='High Priority', color='#F97316', workspace=self.workspace)

        lead = self._lead(tags=[])
        attio_attributes.apply_custom_values_to_lead(
            lead, {attio_attributes.EVENT_LEAD_TAGS: ['VIP', 'High Priority', 'Urgent']}
        )

        self.assertEqual(lead.tags, [
            # The workspace's own tag wins over the default of the same title.
            {'tag_id': str(mine.tag_id), 'title': 'High Priority', 'color': '#F97316'},
            # No definition for Urgent: it stays a bare title.
            'Urgent',
            {'tag_id': str(vip.tag_id), 'title': 'VIP', 'color': '#8B5CF6'},
        ])

    def test_inbound_tags_upgrade_a_bare_title_already_on_the_lead(self):
        from apps.tags.models import Tag

        vip = Tag.objects.create(title='VIP', color='#8B5CF6', is_system_default=True)
        lead = self._lead(tags=['VIP', 'Not A Pana Tag'])
        changed = attio_attributes.apply_custom_values_to_lead(
            lead, {attio_attributes.EVENT_LEAD_TAGS: ['VIP']}
        )

        self.assertEqual(lead.tags, [
            {'tag_id': str(vip.tag_id), 'title': 'VIP', 'color': '#8B5CF6'},
            'Not A Pana Tag',
        ])
        self.assertIn('tags', changed)

    def test_inbound_tags_keep_tags_attio_does_not_know_about(self):
        lead = self._lead(tags=['Not A Pana Tag', 'Sponsor'])
        changed = attio_attributes.apply_custom_values_to_lead(
            lead, {attio_attributes.EVENT_LEAD_TAGS: ['VIP']}
        )
        self.assertEqual(lead.tags, ['Not A Pana Tag', 'VIP'])
        self.assertIn('tags', changed)

    def test_inbound_tags_without_decision_maker_clear_the_flag(self):
        lead = self._lead(decision_maker=True, decision_role='decision_maker', tags=['Decision Maker'])
        changed = attio_attributes.apply_custom_values_to_lead(
            lead, {attio_attributes.EVENT_LEAD_TAGS: ['Urgent']}
        )
        self.assertFalse(lead.decision_maker)
        self.assertEqual(lead.decision_role, '')
        self.assertIn('decision_maker', changed)

    def test_inbound_empty_tags_leave_the_lead_alone(self):
        lead = self._lead(tags=['VIP'], decision_maker=True)
        changed = attio_attributes.apply_custom_values_to_lead(
            lead, {attio_attributes.EVENT_LEAD_TAGS: []}
        )
        self.assertEqual(lead.tags, ['VIP'])
        self.assertTrue(lead.decision_maker)
        self.assertEqual(changed, [])

    def test_inbound_date_only_value_keeps_a_time_set_on_our_side(self):
        """A workspace still on the retired date attribute must not knock the
        time back to midnight on every sync."""
        lead = self._lead(next_follow_up_date=timezone.make_aware(datetime(2026, 7, 1, 9, 30)))
        changed = attio_attributes.apply_custom_values_to_lead(
            lead, {attio_attributes.NEXT_FOLLOW_UP_DATE: '2026-07-01'}
        )
        self.assertEqual(changed, [])
        self.assertEqual(timezone.localtime(lead.next_follow_up_date).hour, 9)

    def test_inbound_timestamp_brings_the_time_back(self):
        lead = self._lead(next_follow_up_date=timezone.make_aware(datetime(2026, 7, 1, 9, 30)))
        changed = attio_attributes.apply_custom_values_to_lead(
            lead, {attio_attributes.NEXT_FOLLOW_UP_DATE: '2026-07-01T14:45:00Z'}
        )
        self.assertIn('next_follow_up_date', changed)
        self.assertEqual(
            lead.next_follow_up_date.astimezone(dt_timezone.utc).isoformat(),
            '2026-07-01T14:45:00+00:00',
        )

    def test_stored_slug_map_avoids_reprovisioning(self):
        with patch.object(attio_attributes, 'provision_for_connection') as mock_provision:
            slug_map, available = attio_service.resolve_custom_attribute_slugs(
                self.connection, 'token'
            )
        mock_provision.assert_not_called()
        self.assertEqual(slug_map['event_lead_tags'], 'event_lead_tags')

    def test_missing_attribute_is_reprovisioned_on_push(self):
        self.connection.config = {}
        self.connection.save(update_fields=['config'])

        with patch.object(attio_attributes, 'provision_for_connection') as mock_provision:
            mock_provision.return_value = {
                'slug_map': dict(SLUG_MAP),
                'created': ALL_TITLES,
                'reused': [],
                'archived': [],
                'errors': [],
            }
            slug_map, available = attio_service.resolve_custom_attribute_slugs(
                self.connection, 'token', ['name', 'email_addresses']
            )

        mock_provision.assert_called_once()
        self.assertEqual(slug_map['lead_source'], 'lead_source')
        self.assertIn('lead_source', available)

    def test_attribute_attio_refuses_to_create_is_not_marked_available(self):
        """A failed create must not be reported as available - Attio 400s the
        whole record when a push writes to a slug that does not exist."""
        resolved = {k: v for k, v in SLUG_MAP.items() if k != 'lead_source'}
        with patch.object(attio_attributes, 'provision_for_connection') as mock_provision:
            mock_provision.return_value = {
                'slug_map': resolved,
                'created': [],
                'reused': [],
                'archived': [],
                'errors': ['Lead Source: HTTP 403: forbidden'],
            }
            slug_map, available = attio_service.resolve_custom_attribute_slugs(
                self.connection, 'token', ['name', 'email_addresses']
            )

        self.assertNotIn('lead_source', available)
        self.assertIn('event_lead_tags', available)

    def test_push_skips_an_attribute_the_workspace_does_not_have(self):
        resolved = {k: v for k, v in SLUG_MAP.items() if k != 'lead_source'}
        available = ['name', 'email_addresses'] + list(resolved.values())
        lead = self._lead(event_interest_level='hot')

        with patch.object(attio_attributes, 'provision_for_connection') as mock_provision, patch.object(
            attio_service, 'get_valid_access_token', return_value=('token', None)
        ), patch.object(attio_service.requests, 'put') as mock_put:
            mock_provision.return_value = {
                'slug_map': resolved,
                'created': [],
                'reused': [],
                'archived': [],
                'errors': ['Lead Source: HTTP 403: forbidden'],
            }
            mock_put.return_value = _json_response({"data": {"id": {"record_id": "rec-1"}}})
            ok, err = attio_service.push_lead_to_attio(
                self.connection, lead, available_attributes=available
            )

        self.assertTrue(ok, err)
        values = mock_put.call_args.kwargs['json']['data']['values']
        self.assertNotIn('lead_source', values)
        self.assertEqual(values['event_lead_interest_level'], [{'option': 'Hot'}])
        self.assertEqual(values['event_name'], [{'value': 'Pana Summit 2026'}])

    def test_push_sends_phone_in_e164(self):
        """Attio rejects the whole record for a phone with no country code."""
        available = ['name', 'email_addresses', 'phone_numbers'] + ALL_SLUGS

        for stored, expected in [
            ('9876543210', '+919876543210'),          # bare national number
            ('+1 415 555 2671', '+14155552671'),      # already international
            ('098765 43210', '+919876543210'),        # trunk prefix and spacing
        ]:
            with self.subTest(stored=stored):
                lead = self._lead(phone=stored)
                with patch.object(
                    attio_service, 'get_valid_access_token', return_value=('token', None)
                ), patch.object(attio_service.requests, 'put') as mock_put:
                    mock_put.return_value = _json_response(
                        {"data": {"id": {"record_id": "rec-1"}}}
                    )
                    ok, err = attio_service.push_lead_to_attio(
                        self.connection, lead, available_attributes=available
                    )
                self.assertTrue(ok, err)
                values = mock_put.call_args.kwargs['json']['data']['values']
                self.assertEqual(
                    values['phone_numbers'], [{'original_phone_number': expected}]
                )

    def test_push_omits_a_phone_that_cannot_be_normalized(self):
        available = ['name', 'email_addresses', 'phone_numbers'] + ALL_SLUGS
        lead = self._lead(phone='12345', event_interest_level='hot')

        with patch.object(attio_service, 'get_valid_access_token', return_value=('token', None)), patch.object(
            attio_service.requests, 'put'
        ) as mock_put:
            mock_put.return_value = _json_response({"data": {"id": {"record_id": "rec-1"}}})
            ok, err = attio_service.push_lead_to_attio(
                self.connection, lead, available_attributes=available
            )

        self.assertTrue(ok, err)
        values = mock_put.call_args.kwargs['json']['data']['values']
        self.assertNotIn('phone_numbers', values)
        # The rest of the lead still goes through.
        self.assertEqual(values['event_lead_interest_level'], [{'option': 'Hot'}])

    def test_follow_up_is_anchored_to_the_event_timezone(self):
        """Pana stores "9:00 AM" pinned to UTC and renders it back in UTC, but
        Attio renders in the reader's zone - so the clock face has to be
        anchored to a real zone or 9:00 AM reads as 2:30 PM in IST."""
        self.event.timezone = 'Asia/Kolkata'
        self.event.save(update_fields=['timezone'])
        lead = self._lead(
            next_follow_up_date=timezone.make_aware(datetime(2026, 9, 24, 9, 0))
        )

        values = self._push(lead)

        # 09:00 IST is 03:30 UTC, which Attio renders back as 9:00 AM in IST.
        self.assertEqual(
            values['next_follow_up_at'], [{'value': '2026-09-24T03:30:00Z'}]
        )

    def test_follow_up_falls_back_to_the_configured_default_timezone(self):
        lead = self._lead(
            next_follow_up_date=timezone.make_aware(datetime(2026, 9, 24, 9, 0))
        )
        # The event is on the model default "UTC", i.e. never configured.
        self.assertEqual(self.event.timezone, 'UTC')

        with self.settings(PANA_DEFAULT_TIMEZONE='Asia/Kolkata'):
            values = self._push(lead)

        self.assertEqual(
            values['next_follow_up_at'], [{'value': '2026-09-24T03:30:00Z'}]
        )

    def test_follow_up_stays_on_utc_when_no_timezone_is_configured(self):
        lead = self._lead(
            next_follow_up_date=timezone.make_aware(datetime(2026, 9, 24, 9, 0))
        )
        with self.settings(PANA_DEFAULT_TIMEZONE=''):
            values = self._push(lead)

        self.assertEqual(
            values['next_follow_up_at'], [{'value': '2026-09-24T09:00:00Z'}]
        )

    def test_follow_up_survives_a_round_trip_unchanged(self):
        """Pushing then syncing back must not drift the time."""
        self.event.timezone = 'Asia/Kolkata'
        self.event.save(update_fields=['timezone'])
        stored = timezone.make_aware(datetime(2026, 9, 24, 9, 0))
        lead = self._lead(next_follow_up_date=stored)

        pushed = self._push(lead)['next_follow_up_at'][0]['value']
        changed = attio_attributes.apply_custom_values_to_lead(
            lead, {attio_attributes.NEXT_FOLLOW_UP_DATE: pushed}
        )

        self.assertEqual(changed, [])
        self.assertEqual(lead.next_follow_up_date, stored)

    def test_unknown_timezone_falls_back_to_utc(self):
        self.event.timezone = 'Not/AZone'
        self.event.save(update_fields=['timezone'])
        lead = self._lead(
            next_follow_up_date=timezone.make_aware(datetime(2026, 9, 24, 9, 0))
        )

        values = self._push(lead)

        self.assertEqual(
            values['next_follow_up_at'], [{'value': '2026-09-24T09:00:00Z'}]
        )

    def test_update_overwrites_multi_value_attributes(self):
        """Attio's PATCH appends to a multi-value attribute and its PUT
        overwrites. Appending leaves a lead whose email changed carrying both
        addresses, and makes a tag removed in Pana unremovable in Attio."""
        lead = self._lead(
            email='mohan@mathiverse.com', tags=['VIP'], phone='9876543210'
        )
        # A lead already linked to an Attio person takes the update path.
        lead.raw_payload = {'crm_links': {'attio': {'id': 'rec-existing'}}}
        lead.save(update_fields=['raw_payload'])

        available = ['name', 'email_addresses', 'phone_numbers'] + ALL_SLUGS
        with patch.object(attio_service, 'get_valid_access_token', return_value=('token', None)), patch.object(
            attio_service.requests, 'put'
        ) as mock_put, patch.object(attio_service.requests, 'patch') as mock_patch:
            mock_put.return_value = _json_response({"data": {"id": {"record_id": "rec-existing"}}})
            ok, err = attio_service.push_lead_to_attio(
                self.connection, lead, available_attributes=available
            )

        self.assertTrue(ok, err)
        mock_patch.assert_not_called()
        self.assertEqual(
            mock_put.call_args.args[0],
            f"{attio_service.ATTIO_API_BASE}/objects/people/records/rec-existing",
        )

        values = mock_put.call_args.kwargs['json']['data']['values']
        # Exactly one email - the lead's own - replaces whatever is on the record.
        self.assertEqual(
            values['email_addresses'], [{'email_address': 'mohan@mathiverse.com'}]
        )
        self.assertEqual(values['event_lead_tags'], [{'option': 'VIP'}])

    def test_stored_map_drops_the_slugs_we_retired(self):
        self.connection.config = {
            attio_attributes.CONFIG_SLUG_MAP_KEY: {
                'lead_status': 'lead_status',
                'lead_tag': 'lead_tag',
                'lead_notes': 'lead_notes',
                'event_source': 'event_source',
                'event_name': 'event_name',
            }
        }
        self.connection.save(update_fields=['config'])

        attio_attributes.store_slug_map(self.connection, dict(SLUG_MAP))

        self.connection.refresh_from_db()
        self.assertEqual(
            sorted(self.connection.config[attio_attributes.CONFIG_SLUG_MAP_KEY]),
            sorted(attio_attributes.CUSTOM_ATTRIBUTE_KEYS),
        )
