"""Who lands in a campaign's Audience tab.

A registration campaign's audience is derived: membership is the submission
itself, not `lead.source` — source is a guess about where someone came from, a
FormSubmission against the event is the record of them filling the form in.

An RSVP campaign's is picked instead. Its first step is the invitation, so the
people worth listing are the ones who have *not* registered yet; deriving it
from submissions would only ever invite people who already said yes.
"""

from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.events.models.event import Event
from apps.forms.models import Form, FormModule, FormStatus, FormSubmission
from apps.leads.models import Person
from apps.leads.models.lead import Lead
from apps.users.models.user import User
from apps.whatsapp.models.campaign import (
    WhatsAppCampaign,
    WhatsAppCampaignEnrollment,
    WhatsAppCampaignStep,
)
from apps.whatsapp.services.campaign_enrollment import (
    enroll_audience_for_campaign,
    get_campaign_preview_leads,
)
from apps.workspaces.models.membership import WorkspaceMembership
from apps.workspaces.models.workspace import Workspace


class CampaignAudienceSplitTest(TestCase):
    def setUp(self):
        self.user = User.objects.create(email='audience@example.com')
        self.workspace = Workspace.objects.create(name='Audience WS', owner=self.user)
        self.event = Event.objects.create(
            workspace=self.workspace,
            owner=self.user,
            name='Flow Check',
            start_datetime='2026-01-01T10:00:00Z',
            end_datetime='2026-01-01T11:00:00Z',
        )
        self.other_event = Event.objects.create(
            workspace=self.workspace,
            owner=self.user,
            name='Some Other Event',
            start_datetime='2026-02-01T10:00:00Z',
            end_datetime='2026-02-01T11:00:00Z',
        )

    # --- helpers -------------------------------------------------------

    def _form(self, template_key):
        """A published form; `None` stands for one built by hand, with no key."""
        settings = {'form_template_key': template_key} if template_key else {}
        return Form.objects.create(
            workspace=self.workspace,
            name=template_key or 'Hand-built',
            module=FormModule.LEADS,
            status=FormStatus.PUBLISHED,
            settings=settings,
        )

    def _lead(self, name, phone='919000000001'):
        return Lead.objects.create(
            workspace=self.workspace,
            event=self.event,
            person=Person.objects.create(full_name=name, primary_phone=phone),
            first_name=name,
            phone=phone,
            whatsapp_phone=phone,
            source='form',
        )

    def _walkin(self):
        """On the event, but never filled anything in."""
        return Lead.objects.create(
            workspace=self.workspace,
            event=self.event,
            person=Person.objects.create(full_name='Walkin', primary_phone='919000000009'),
            first_name='Walkin',
            phone='919000000009',
            source='manual',
        )

    def _other_event_lead(self, name):
        """In Contacts, but attached to a different event."""
        return Lead.objects.create(
            workspace=self.workspace,
            event=self.other_event,
            person=Person.objects.create(full_name=name, primary_phone='919000000008'),
            first_name=name,
            phone='919000000008',
            source='form',
        )

    def _submits(self, lead, form, event=None):
        return FormSubmission.objects.create(
            form=form,
            event=event or self.event,
            lead=lead,
            converted_to_lead=True,
            data={},
        )

    def _campaign(self, trigger_type):
        return WhatsAppCampaign.objects.create(
            workspace=self.workspace,
            event=self.event,
            name=f'C {trigger_type}',
            trigger_type=trigger_type,
        )

    def _audience(self, trigger_type, scope=None):
        return set(
            get_campaign_preview_leads(self._campaign(trigger_type), scope=scope)
            .values_list('first_name', flat=True)
        )

    # --- a registration audience is derived from submissions -----------

    def test_registration_form_submitters_are_in_the_registration_campaign(self):
        lead = self._lead('RegFull')
        self._submits(lead, self._form('event_registration_full'))

        self.assertIn('RegFull', self._audience('form_submitted'))

    def test_webinar_registration_counts_as_registration(self):
        lead = self._lead('Webinar')
        self._submits(lead, self._form('webinar_registration'))

        self.assertIn('Webinar', self._audience('form_submitted'))

    def test_an_rsvp_form_submitter_is_a_registration(self):
        # Excluded here once, while the signal that enrols people as they submit
        # never looked at the template at all — so the same person on the same
        # form was in or out depending only on whether the campaign happened to
        # be active when they filled it in. From the visitor's side there is one
        # form on one landing page, and submitting it is them saying they are
        # coming; which template it was built from is not theirs to know.
        lead = self._lead('Rsvp')
        self._submits(lead, self._form('meetup_rsvp'))

        self.assertIn('Rsvp', self._audience('form_submitted'))

    def test_an_approval_rsvp_form_submitter_is_a_registration(self):
        lead = self._lead('RsvpApproval')
        self._submits(lead, self._form('meetup_rsvp_approval'))

        self.assertIn('RsvpApproval', self._audience('form_submitted'))

    def test_a_hand_built_form_counts_as_registration(self):
        # No template key at all — a missing JSON key reads as NULL, and a plain
        # NOT IN would drop every form an organiser built from scratch.
        lead = self._lead('HandBuilt')
        self._submits(lead, self._form(None))

        self.assertIn('HandBuilt', self._audience('form_submitted'))

    def test_someone_who_never_submitted_a_form_is_not_a_registration(self):
        # A walk-in, a badge scan, an import: on the event, but nobody the
        # trigger would ever have matched.
        self._walkin()

        self.assertNotIn('Walkin', self._audience('form_submitted'))

    def test_a_submission_against_another_event_does_not_leak_in(self):
        lead = self._lead('OtherEvent')
        self._submits(lead, self._form('event_registration_full'), event=self.other_event)

        self.assertNotIn('OtherEvent', self._audience('form_submitted'))

    def test_lead_source_alone_does_not_get_you_in(self):
        # source='form' with no submission behind it — the old rule let this
        # through, which is what put walk-ins and imports on the list.
        self._lead('SourceOnly')

        self.assertNotIn('SourceOnly', self._audience('form_submitted'))

    # --- an RSVP audience is picked from Contacts ----------------------

    def test_rsvp_lists_people_who_never_submitted_anything(self):
        # The whole point: these are the people still worth inviting.
        self._walkin()

        self.assertIn('Walkin', self._audience('rsvp_accepted'))

    def test_rsvp_does_not_filter_by_which_form_someone_filled(self):
        registered = self._lead('Registered')
        self._submits(registered, self._form('event_registration_full'))

        self.assertIn('Registered', self._audience('rsvp_accepted'))

    def test_rsvp_keeps_to_this_event_by_default(self):
        self._other_event_lead('Elsewhere')

        self.assertNotIn('Elsewhere', self._audience('rsvp_accepted'))

    def test_rsvp_reaches_the_whole_workspace_when_asked(self):
        self._other_event_lead('Elsewhere')

        self.assertIn(
            'Elsewhere', self._audience('rsvp_accepted', scope='all'),
        )

    def test_scope_does_nothing_to_a_registration_audience(self):
        # Only an RSVP audience is picked, so widening the others would hand
        # someone a list the trigger will never enrol from.
        self._other_event_lead('Elsewhere')

        self.assertNotIn(
            'Elsewhere', self._audience('form_submitted', scope='all'),
        )

    # --- people already in the campaign stay visible --------------------

    def test_an_enrolled_lead_stays_listed_even_when_they_stop_matching(self):
        # Otherwise they vanish from the list while messages are still going out.
        from apps.whatsapp.models.campaign import WhatsAppCampaignEnrollment

        lead = self._lead('Enrolled')
        campaign = self._campaign('form_submitted')
        WhatsAppCampaignEnrollment.objects.create(campaign=campaign, lead=lead)

        listed = set(
            get_campaign_preview_leads(campaign).values_list('first_name', flat=True)
        )
        self.assertIn('Enrolled', listed)

    def test_one_person_appears_once_however_many_times_they_submitted(self):
        lead = self._lead('Twice')
        form = self._form('event_registration_full')
        self._submits(lead, form)
        self._submits(lead, form)

        names = list(
            get_campaign_preview_leads(self._campaign('form_submitted'))
            .values_list('first_name', flat=True)
        )
        self.assertEqual(names.count('Twice'), 1)


class AudienceExportTest(TestCase):
    """The Audience tab's rows, as a file."""

    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            email='export@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(name='Export WS')
        WorkspaceMembership.objects.create(
            user=self.user, workspace=self.workspace, role='owner',
        )
        self.client.force_authenticate(user=self.user)
        self.event = Event.objects.create(
            workspace=self.workspace,
            owner=self.user,
            name='Export Event',
            start_datetime='2026-01-01T10:00:00Z',
            end_datetime='2026-01-01T11:00:00Z',
        )
        self.campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace,
            event=self.event,
            name='Export Campaign',
            trigger_type='form_submitted',
        )
        self.form = Form.objects.create(
            workspace=self.workspace,
            name='Reg',
            module=FormModule.LEADS,
            status=FormStatus.PUBLISHED,
            settings={'form_template_key': 'event_registration_full'},
        )

    def _registers(self, name, phone):
        lead = Lead.objects.create(
            workspace=self.workspace,
            event=self.event,
            person=Person.objects.create(full_name=name, primary_phone=phone),
            first_name=name,
            phone=phone,
            whatsapp_phone=phone,
            source='form',
        )
        FormSubmission.objects.create(
            form=self.form, event=self.event, lead=lead,
            converted_to_lead=True, data={},
        )
        return lead

    def _export(self):
        resp = self.client.get(
            f'/api/v1/{self.workspace.id}/whatsapp-campaigns/{self.campaign.id}/export-audience/'
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        return resp

    def test_it_comes_back_as_a_downloadable_csv(self):
        resp = self._export()
        self.assertEqual(resp['Content-Type'], 'text/csv')
        self.assertIn('attachment;', resp['Content-Disposition'])
        self.assertIn('export-campaign-audience.csv', resp['Content-Disposition'])

    def test_it_carries_the_people_who_registered(self):
        self._registers('Ada', '919000000001')
        body = self._export().content.decode()

        self.assertIn('Ada', body)
        self.assertIn('919000000001', body)

    def test_it_leaves_out_people_the_audience_leaves_out(self):
        # A walk-in is not in the list on screen, so it is not in the file.
        Lead.objects.create(
            workspace=self.workspace,
            event=self.event,
            person=Person.objects.create(full_name='Walkin', primary_phone='919000000009'),
            first_name='Walkin',
            phone='919000000009',
            source='manual',
        )
        self.assertNotIn('Walkin', self._export().content.decode())

    def test_it_says_who_can_and_cannot_be_messaged(self):
        # The usual reason for reaching for the export: a phoneless registrant
        # is listed but will never be sent anything.
        lead = self._registers('NoPhone', '')
        lead.phone = ''
        lead.save(update_fields=['phone'])

        body = self._export().content.decode()
        self.assertIn('Skipped - no WhatsApp number', body)

    def test_the_header_row_names_every_column(self):
        header = self._export().content.decode().splitlines()[0]
        for column in ['First name', 'Phone', 'In campaign', 'Eligibility', 'Progress']:
            self.assertIn(column, header)


class BulkPhoneNumberTest(TestCase):
    """Inviting people who are not contacts yet.

    Both audience pickers work off Contacts, so neither could reach someone who
    has never been captured — which is most of an invite list.
    """

    def setUp(self):
        self.user = User.objects.create(email='numbers@example.com')
        self.workspace = Workspace.objects.create(
            name='Numbers WS', owner=self.user, is_whatsapp_enabled=True,
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            owner=self.user,
            name='Numbers Event',
            start_datetime='2026-01-01T10:00:00Z',
            end_datetime='2026-01-01T11:00:00Z',
        )
        self.campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace,
            event=self.event,
            name='Invites',
            status='active',
            trigger_type='rsvp_accepted',
        )
        WhatsAppCampaignStep.objects.create(
            campaign=self.campaign,
            step_order=1,
            template_type='event_invitation',
            delay_days=0, delay_hours=0, delay_minutes=0,
        )

    def _add(self, numbers):
        from apps.whatsapp.services.campaign_enrollment import enroll_phone_numbers

        return enroll_phone_numbers(self.campaign, numbers)

    def _enrolled_phones(self):
        return set(
            WhatsAppCampaignEnrollment.objects
            .filter(campaign=self.campaign)
            .values_list('lead__phone', flat=True)
        )

    def test_a_number_nobody_has_seen_becomes_a_contact_and_joins(self):
        result = self._add(['919000000001'])

        self.assertEqual(result['created_count'], 1)
        self.assertEqual(result['enrolled_count'], 1)
        # Stored E.164, the shape every other path uses. It used to be saved in
        # Meta's wire format instead, so the same person read as two different
        # numbers in exports and anywhere the comparison was exact.
        self.assertIn('+919000000001', self._enrolled_phones())

    def test_a_number_already_on_file_is_reused(self):
        Lead.objects.create(
            workspace=self.workspace,
            event=self.event,
            person=Person.objects.create(full_name='Ada', primary_phone='919000000001'),
            first_name='Ada',
            phone='919000000001',
            whatsapp_phone='919000000001',
            source='form',
        )

        result = self._add(['919000000001'])

        self.assertEqual(result['created_count'], 0)
        self.assertEqual(result['enrolled_count'], 1)
        self.assertEqual(Lead.objects.filter(phone='919000000001').count(), 1)

    def test_the_same_number_twice_in_one_paste_lands_once(self):
        result = self._add(['919000000001', '919000000001'])

        self.assertEqual(result['created_count'], 1)
        self.assertEqual(len(self._enrolled_phones()), 1)

    def test_it_names_what_was_not_a_phone_number(self):
        # A tallied count sends the person back to hunt for the bad row.
        result = self._add(['919000000001', 'not-a-number', '12'])

        self.assertEqual(result['enrolled_count'], 1)
        self.assertIn('not-a-number', result['invalid'])
        self.assertIn('12', result['invalid'])

    def test_blank_lines_are_not_an_error(self):
        result = self._add(['919000000001', '', '   '])

        self.assertEqual(result['enrolled_count'], 1)
        self.assertEqual(result['invalid'], [])

    def test_nothing_usable_enrols_nobody(self):
        result = self._add(['', 'nope'])

        self.assertEqual(result['enrolled_count'], 0)
        self.assertEqual(result['created_count'], 0)


class ExcludeRegisteredTest(TestCase):
    """Keeping an invitation away from people who already registered.

    An invitation asks whether someone is coming. Sending it to a person who
    filled the registration form asks a question they have answered.
    """

    def setUp(self):
        self.user = User.objects.create(email='exclude@example.com')
        self.workspace = Workspace.objects.create(
            name='Exclude WS', owner=self.user, is_whatsapp_enabled=True,
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            owner=self.user,
            name='Exclude Event',
            start_datetime='2026-01-01T10:00:00Z',
            end_datetime='2026-01-01T11:00:00Z',
        )
        self.campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace,
            event=self.event,
            name='Invites',
            trigger_type='rsvp_accepted',
        )
        self.form = Form.objects.create(
            workspace=self.workspace,
            name='Reg',
            module=FormModule.LEADS,
            status=FormStatus.PUBLISHED,
        )

    def _lead(self, name, phone):
        return Lead.objects.create(
            workspace=self.workspace,
            event=self.event,
            person=Person.objects.create(full_name=name, primary_phone=phone),
            first_name=name,
            phone=phone,
            source='manual',
        )

    def _registers(self, lead):
        FormSubmission.objects.create(
            form=self.form, event=self.event, lead=lead,
            converted_to_lead=True, data={},
        )

    def _remaining(self):
        from apps.whatsapp.services.campaign_enrollment import (
            drop_people_already_registered,
        )

        qs = Lead.objects.filter(workspace=self.workspace)
        return set(
            drop_people_already_registered(qs, self.campaign)
            .values_list('first_name', flat=True)
        )

    def test_a_registrant_is_left_out(self):
        registered = self._lead('Ada', '919000000001')
        self._registers(registered)

        self.assertNotIn('Ada', self._remaining())

    def test_everyone_else_stays(self):
        self._lead('Grace', '919000000002')

        self.assertIn('Grace', self._remaining())

    def test_registering_for_another_event_does_not_count(self):
        other = Event.objects.create(
            workspace=self.workspace,
            owner=self.user,
            name='Other',
            start_datetime='2026-02-01T10:00:00Z',
            end_datetime='2026-02-01T11:00:00Z',
        )
        lead = self._lead('Grace', '919000000002')
        FormSubmission.objects.create(
            form=self.form, event=other, lead=lead,
            converted_to_lead=True, data={},
        )

        self.assertIn('Grace', self._remaining())

    def test_the_rule_only_applies_when_asked_for(self):
        from apps.whatsapp.services.campaign_enrollment import (
            EXCLUDE_REGISTERED_KEY, enroll_audience_for_campaign,
        )

        registered = self._lead('Ada', '919000000001')
        self._registers(registered)
        WhatsAppCampaignStep.objects.create(
            campaign=self.campaign, step_order=1,
            template_type='event_invitation',
            delay_days=0, delay_hours=0, delay_minutes=0,
        )

        without = enroll_audience_for_campaign(self.campaign, {})
        self.assertEqual(without['enrolled_count'], 1)

        WhatsAppCampaignEnrollment.objects.all().delete()
        with_rule = enroll_audience_for_campaign(
            self.campaign, {EXCLUDE_REGISTERED_KEY: True},
        )
        self.assertEqual(with_rule['enrolled_count'], 0)


class PreviewFilterEndpointTest(TestCase):
    """The builder's match count comes from its own POST route.

    It used to share 'preview-audience' with the GET action that lists the
    campaign's own audience. DRF matched that one first and answered every POST
    with 405, so the count sat on "Counting…" and no match was ever listed.
    """

    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            email='previewfilter@example.com', password='password',
        )
        self.workspace = Workspace.objects.create(name='Preview WS')
        WorkspaceMembership.objects.create(
            user=self.user, workspace=self.workspace, role='owner',
        )
        self.client.force_authenticate(user=self.user)
        self.event = Event.objects.create(
            workspace=self.workspace,
            owner=self.user,
            name='Preview Event',
            start_datetime='2026-01-01T10:00:00Z',
            end_datetime='2026-01-01T11:00:00Z',
        )
        self.campaign = WhatsAppCampaign.objects.create(
            workspace=self.workspace,
            event=self.event,
            name='Preview Campaign',
            trigger_type='rsvp_accepted',
        )
        for i in range(7):
            Lead.objects.create(
                workspace=self.workspace,
                event=self.event,
                person=Person.objects.create(
                    full_name=f'P{i}', primary_phone=f'91900000{i:04d}',
                ),
                first_name=f'P{i}',
                phone=f'91900000{i:04d}',
                source='manual',
            )

    def _post(self, body):
        return self.client.post(
            f'/api/v1/{self.workspace.id}/whatsapp-campaigns/{self.campaign.id}/preview-filter/',
            body,
            format='json',
        )

    def test_it_answers_a_post(self):
        resp = self._post({'audience_filter': {}})
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertEqual(resp.data['count'], 7)

    def test_it_lists_as_many_as_the_builder_asks_for(self):
        # Ignoring sample_size capped the table at five while the count beside
        # it said seven.
        resp = self._post({'audience_filter': {}, 'sample_size': 50})
        self.assertEqual(len(resp.data['sample']), 7)

    def test_it_still_defaults_to_a_small_sample(self):
        resp = self._post({'audience_filter': {}})
        self.assertEqual(len(resp.data['sample']), 5)

    def test_a_sample_size_cannot_drag_the_whole_table_out(self):
        resp = self._post({'audience_filter': {}, 'sample_size': 100000})
        self.assertEqual(resp.data['limit'], 200)

    def test_a_nonsense_sample_size_does_not_500(self):
        resp = self._post({'audience_filter': {}, 'sample_size': 'lots'})
        self.assertEqual(resp.status_code, status.HTTP_200_OK)

    def test_the_rows_carry_a_phone_for_a_whatsapp_table(self):
        # The email builder's sample has no phone column; this one needs it.
        resp = self._post({'audience_filter': {}, 'sample_size': 1})
        self.assertIn('phone', resp.data['sample'][0])

    def _enroll(self, lead, status_value='active'):
        WhatsAppCampaignEnrollment.objects.create(
            campaign=self.campaign, lead=lead, status=status_value,
        )

    def _give_the_campaign_a_step(self):
        # enroll_audience_for_campaign refuses a campaign with no steps, so a
        # bulk-add test that skipped this would pass for the wrong reason.
        WhatsAppCampaignStep.objects.create(
            campaign=self.campaign,
            step_order=1,
            template_type='event_invitation',
        )

    def test_it_says_who_has_already_registered(self):
        # Lead.source cannot answer this: 'form' only means they arrived via
        # some form, and someone added by hand who later registered still reads
        # 'manual'. What the list is read for is whether the registration
        # campaign is already messaging them.
        form = Form.objects.create(
            workspace=self.workspace, name='Reg', status=FormStatus.PUBLISHED,
            settings={'default_event_id': str(self.event.id)},
        )
        registrant = Lead.objects.get(first_name='P0')
        FormSubmission.objects.create(
            form=form, event=self.event, lead=registrant, data={},
        )

        resp = self._post({'audience_filter': {}, 'sample_size': 50})
        by_phone = {row['phone']: row['is_registered'] for row in resp.data['sample']}
        self.assertTrue(by_phone['919000000000'])
        self.assertFalse(by_phone['919000000001'])

    def test_nobody_is_marked_registered_on_an_event_with_no_form(self):
        resp = self._post({'audience_filter': {}, 'sample_size': 50})
        self.assertTrue(all(not row['is_registered'] for row in resp.data['sample']))

    def test_a_submission_on_another_event_does_not_count(self):
        other = Event.objects.create(
            workspace=self.workspace, owner=self.user, name='Elsewhere',
            start_datetime='2026-02-01T10:00:00Z',
            end_datetime='2026-02-01T11:00:00Z',
        )
        form = Form.objects.create(
            workspace=self.workspace, name='Other', status=FormStatus.PUBLISHED,
        )
        FormSubmission.objects.create(
            form=form, event=other, lead=Lead.objects.get(first_name='P0'), data={},
        )

        resp = self._post({'audience_filter': {}, 'sample_size': 50})
        by_phone = {row['phone']: row['is_registered'] for row in resp.data['sample']}
        self.assertFalse(by_phone['919000000000'])

    def test_someone_already_in_the_campaign_drops_out_of_the_list(self):
        # This table is who is left to add. Keeping a member in it put the same
        # person in both tables, so adding them looked like it had done nothing.
        self._enroll(Lead.objects.get(first_name='P0'))
        resp = self._post({'audience_filter': {}, 'sample_size': 50})
        self.assertEqual(resp.data['count'], 6)
        self.assertNotIn('919000000000', [row['phone'] for row in resp.data['sample']])

    def test_the_count_only_promises_people_add_all_will_take(self):
        for name in ('P0', 'P1', 'P2'):
            self._enroll(Lead.objects.get(first_name=name))
        resp = self._post({'audience_filter': {}})
        self.assertEqual(resp.data['count'], 4)

    def test_someone_removed_is_offered_back(self):
        # Removed is not a member. The enrolled table leaves them out too, so
        # excluding them here would put them out of reach of the builder.
        self._enroll(Lead.objects.get(first_name='P0'), 'removed')
        resp = self._post({'audience_filter': {}, 'sample_size': 50})
        self.assertEqual(resp.data['count'], 7)
        self.assertIn('919000000000', [row['phone'] for row in resp.data['sample']])

    def test_add_all_takes_the_person_it_offered_back(self):
        # The count above says 7, so all seven have to actually enrol — the
        # removed row is revived, since (campaign, lead) is unique.
        lead = Lead.objects.get(first_name='P0')
        self._enroll(lead, 'removed')
        self._give_the_campaign_a_step()
        result = enroll_audience_for_campaign(self.campaign, {}, user=self.user)
        self.assertEqual(result['enrolled_count'], 7)
        self.assertEqual(
            WhatsAppCampaignEnrollment.objects.get(
                campaign=self.campaign, lead=lead,
            ).status,
            'active',
        )

    def test_add_all_still_skips_a_live_member(self):
        self._enroll(Lead.objects.get(first_name='P0'))
        self._give_the_campaign_a_step()
        result = enroll_audience_for_campaign(self.campaign, {}, user=self.user)
        self.assertEqual(result['enrolled_count'], 6)
        self.assertEqual(result['skipped_count'], 1)
