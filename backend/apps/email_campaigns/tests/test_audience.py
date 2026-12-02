"""Tests for email campaign audience filtering."""

from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import SimpleTestCase, TestCase
from rest_framework.test import APIClient

from apps.email_campaigns.models import EmailSequence, SequenceTriggerType
from apps.email_campaigns.services.audience import (
    audience_filter_to_params,
    build_audience_queryset,
    parse_require_consent,
)
from apps.leads.models.lead import Lead
from apps.leads.models.person import Person
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class AudienceFilterTests(TestCase):
    def setUp(self):
        self.workspace = Workspace.objects.create(name='Test WS', slug='test-ws')
        Lead.objects.create(
            workspace=self.workspace,
            person=Person.objects.create(
                primary_email='consented@example.com',
                full_name='A',
            ),
            email='consented@example.com',
            first_name='A',
            consent_given=True,
        )
        Lead.objects.create(
            workspace=self.workspace,
            person=Person.objects.create(
                primary_email='nocon@example.com',
                full_name='B',
            ),
            email='nocon@example.com',
            first_name='B',
            consent_given=False,
        )

    def test_require_consent_filters_leads(self):
        qs = build_audience_queryset(
            self.workspace.id,
            {},
            require_consent=True,
        )
        self.assertEqual(qs.count(), 1)
        self.assertEqual(qs.first().email, 'consented@example.com')

    def test_audience_filter_to_params(self):
        params = audience_filter_to_params({
            'event_id': 'abc',
            'source': 'apollo',
            'status': 'new',
            'cf_industry': 'tech',
        })
        # Event scoping is gone; the key is ignored.
        self.assertNotIn('event_id', params)
        self.assertEqual(params['source'], 'apollo')
        self.assertEqual(params['status'], 'new')
        self.assertEqual(params['cf_industry'], 'tech')


class ParseRequireConsentTests(SimpleTestCase):
    def test_false_string_is_false(self):
        self.assertFalse(parse_require_consent('false', default=True))
        self.assertFalse(parse_require_consent('0', default=True))
        self.assertTrue(parse_require_consent('true', default=False))
        self.assertTrue(parse_require_consent(None, default=True))
        self.assertFalse(parse_require_consent(None, default=False))


class PreviewAudienceConsentQueryTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='preview-consent@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(
            name='Preview Consent',
            slug='preview-consent',
        )
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            role='admin',
            is_active=True,
        )
        self.sequence = EmailSequence.objects.create(
            workspace=self.workspace,
            name='List',
            trigger_type=SequenceTriggerType.AUDIENCE,
            require_consent=True,
            created_by=self.user,
        )
        self._lead('consented@example.com', consent=True)
        self._lead('nocon@example.com', consent=False)
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        self.url = (
            f'/api/v1/{self.workspace.id}/email-sequences/'
            f'{self.sequence.id}/preview-audience/'
        )

    def _lead(self, email, *, consent):
        person = Person.objects.create(primary_email=email, full_name=email)
        return Lead.objects.create(
            workspace=self.workspace,
            person=person,
            email=email,
            first_name='A',
            consent_given=consent,
        )

    def _preview(self, **params):
        with patch(
            'apps.email_campaigns.api.views.workspace_has_email_campaigns_access',
            return_value=True,
        ):
            return self.client.get(self.url, params)

    def test_saved_flag_filters_until_query_overrides_it(self):
        saved = self._preview()
        self.assertEqual(saved.status_code, 200)
        self.assertEqual(saved.data['count'], 1)
        self.assertTrue(saved.data['require_consent'])
        self.assertEqual(
            saved.data['sample'][0]['email'],
            'consented@example.com',
        )

        # Sequence row is still require_consent=True. This is the request the
        # list sends as soon as the toggle turns off, before the PATCH commits.
        overridden = self._preview(require_consent='false')
        self.assertEqual(overridden.status_code, 200)
        self.assertEqual(overridden.data['count'], 2)
        self.assertFalse(overridden.data['require_consent'])
        self.sequence.refresh_from_db()
        self.assertTrue(self.sequence.require_consent)

        restored = self._preview(require_consent='true')
        self.assertEqual(restored.status_code, 200)
        self.assertEqual(restored.data['count'], 1)
        self.assertTrue(restored.data['require_consent'])


class PreviewAudienceEnrollmentTests(PreviewAudienceConsentQueryTests):
    """Preview rows say who is already in the campaign, for the single Leads list."""

    def test_rows_carry_enrollment(self):
        from apps.email_campaigns.models import EnrollmentStatus, SequenceEnrollment

        added = Lead.objects.get(email='consented@example.com')
        SequenceEnrollment.objects.create(
            sequence=self.sequence, lead=added, status=EnrollmentStatus.ACTIVE,
            current_step_order=2,
        )
        rows = {r['email']: r for r in self._preview(require_consent='false').data['sample']}
        self.assertEqual(rows['consented@example.com']['enrollment']['status'], 'active')
        self.assertEqual(rows['consented@example.com']['enrollment']['current_step_order'], 2)
        self.assertIsNone(rows['nocon@example.com']['enrollment'])

    def test_removed_enrollment_counts_as_not_added(self):
        from apps.email_campaigns.models import EnrollmentStatus, SequenceEnrollment

        SequenceEnrollment.objects.create(
            sequence=self.sequence,
            lead=Lead.objects.get(email='consented@example.com'),
            status=EnrollmentStatus.REMOVED,
        )
        row = self._preview().data['sample'][0]
        self.assertIsNone(row['enrollment'])


class PreviewAudienceMembershipTests(TestCase):
    """The builder pages through Not added / In campaign, beyond one page."""

    def setUp(self):
        from apps.email_campaigns.models import SequenceEnrollment

        self.user = User.objects.create_user(email='membership@test.com', password='x')
        self.workspace = Workspace.objects.create(name='Membership', slug='membership')
        WorkspaceMembership.objects.create(
            workspace=self.workspace, user=self.user, role='admin', is_active=True
        )
        self.sequence = EmailSequence.objects.create(
            workspace=self.workspace,
            name='List',
            trigger_type=SequenceTriggerType.AUDIENCE,
            require_consent=False,
            created_by=self.user,
        )
        self.leads = [self._lead(f'p{i}@example.com', f'Co{i}') for i in range(7)]
        # Two in the campaign; one removed (counts as not added again).
        for lead in self.leads[:2]:
            SequenceEnrollment.objects.create(sequence=self.sequence, lead=lead, status='active')
        SequenceEnrollment.objects.create(
            sequence=self.sequence, lead=self.leads[2], status='removed'
        )
        self.client = APIClient()
        self.client.force_authenticate(user=self.user)
        self.url = (
            f'/api/v1/{self.workspace.id}/email-sequences/'
            f'{self.sequence.id}/preview-audience/'
        )

    def _lead(self, email, company):
        person = Person.objects.create(primary_email=email, full_name=email)
        return Lead.objects.create(
            workspace=self.workspace, person=person, email=email,
            first_name=email, company=company,
        )

    def _preview(self, **params):
        with patch(
            'apps.email_campaigns.api.views.workspace_has_email_campaigns_access',
            return_value=True,
        ):
            return self.client.get(self.url, params)

    def test_counts_and_tabs(self):
        res = self._preview(sample_size=3)
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data['counts'], {'all': 7, 'added': 2, 'not_added': 5})

        not_added_ids = set()
        for offset in (0, 3):
            page = self._preview(membership='not_added', sample_size=3, offset=offset)
            self.assertEqual(page.data['count'], 5)
            for row in page.data['sample']:
                self.assertIsNone(row['enrollment'])
                not_added_ids.add(str(row['id']))
        self.assertEqual(not_added_ids, {str(lead.id) for lead in self.leads[2:]})

        added = self._preview(membership='added', sample_size=10)
        self.assertEqual(added.data['count'], 2)
        self.assertTrue(all(row['enrollment'] for row in added.data['sample']))

    def test_same_email_on_another_lead_counts_as_added(self):
        # Same email as an enrolled lead (different First Name + Company).
        twin = Lead.objects.create(
            workspace=self.workspace, person=self.leads[0].person,
            email='p0@example.com', first_name='Twin', company='Other Co',
        )
        res = self._preview(membership='added', sample_size=10)
        ids = {str(row['id']) for row in res.data['sample']}
        self.assertIn(str(twin.id), ids)
        row = next(r for r in res.data['sample'] if str(r['id']) == str(twin.id))
        self.assertIsNotNone(row['enrollment'])

    def test_unknown_membership_falls_back_to_all(self):
        res = self._preview(membership='bogus', sample_size=10)
        self.assertEqual(res.data['count'], 7)


class PreviewAudienceHiddenByConsentTests(PreviewAudienceMembershipTests):
    def test_reports_leads_the_consent_switch_hides(self):
        self.sequence.require_consent = True
        self.sequence.save(update_fields=['require_consent'])
        Lead.objects.filter(pk=self.leads[0].pk).update(consent_given=True)
        res = self._preview(sample_size=1)
        self.assertEqual(res.data['counts']['all'], 1)
        self.assertEqual(res.data['hidden_by_consent'], 6)
        off = self._preview(sample_size=1, require_consent='false')
        self.assertEqual(off.data['hidden_by_consent'], 0)
