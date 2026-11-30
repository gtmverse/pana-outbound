"""Tests for lead CSV export API."""

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from datetime import datetime
from rest_framework import status
from rest_framework.test import APIClient

from apps.custom_fields.models import CustomField
from apps.events.models import Event
from apps.leads.models import Lead, Person, WorkspaceContact
from apps.leads.models.note import LeadNote
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class LeadCsvExportTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            email='export-leads@test.com',
            password='secret123',
            name='Export Tester',
        )
        self.workspace = Workspace.objects.create(name='Export WS')
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            is_active=True,
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            name='Summit 2026',
            owner=self.user,
            start_date='2026-06-01',
            end_date='2026-06-02',
        )
        self.person = Person.objects.create(
            primary_email='alice@example.com',
            full_name='Alice Example',
        )
        self.lead = Lead.objects.create(
            workspace=self.workspace,
            event=self.event,
            person=self.person,
            source='form',
            first_name='Alice',
            last_name='Example',
            display_name='Alice Example',
            email='alice@example.com',
            company='Acme',
            job_title='Director',
            status='qualified',
            event_interest_level='hot',
            next_follow_up_date=timezone.make_aware(datetime(2026, 5, 22, 9, 0)),
            lead_score=80,
            captured_by=self.user,
            assigned_to=self.user,
            notes='Legacy booth note',
            city='Austin',
            country='United States',
            custom_fields_data={'budget': 'Enterprise'},
            raw_payload={
                'attribution': {
                    'utm_source': 'newsletter',
                    'referrer': 'https://partner.com',
                }
            },
        )
        WorkspaceContact.objects.create(
            workspace=self.workspace,
            person=self.person,
            pana_lifecycle_stage='lead',
        )
        self.client.force_authenticate(user=self.user)

    def test_export_returns_csv_with_standard_columns(self):
        url = f'/api/v1/{self.workspace.id}/leads/export/'
        resp = self.client.get(url)
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        self.assertIn('text/csv', resp['Content-Type'])
        self.assertIn('attachment', resp['Content-Disposition'])

        body = resp.content.decode('utf-8-sig')
        lines = body.strip().splitlines()
        self.assertGreaterEqual(len(lines), 2)
        header = lines[0]
        self.assertIn('Email', header)
        self.assertIn('Company', header)
        self.assertIn('Notes', header)
        self.assertIn('Activities', header)
        self.assertIn('Lifecycle', header)
        self.assertIn('Lead Type', header)
        self.assertIn('Next Follow Up', header)
        self.assertIn('Assigned to', header)
        self.assertIn('Created by', header)
        self.assertIn('Created', header)
        self.assertIn('Last updated', header)
        self.assertIn('Country', header)
        self.assertIn('UTM Source', header)
        import csv
        from io import StringIO

        parsed = list(csv.DictReader(StringIO(body)))
        self.assertEqual(len(parsed), 1)
        row = parsed[0]
        self.assertEqual(row['Email'], 'alice@example.com')
        self.assertEqual(row['Company'], 'Acme')
        self.assertEqual(row['Notes'], 'Legacy booth note')
        self.assertEqual(row['Lifecycle'], 'Lead')
        self.assertEqual(row['Lead Type'], 'Hot')
        self.assertIn('2026-05-22', row['Next Follow Up'])
        self.assertEqual(row['Assigned to'], 'Export Tester')
        self.assertEqual(row['Created by'], 'Export Tester')
        self.assertEqual(row['City'], 'Austin')
        self.assertEqual(row['Country'], 'United States')
        self.assertEqual(row['UTM Source'], 'newsletter')

    def test_export_includes_chat_notes_instead_of_legacy(self):
        LeadNote.objects.create(lead=self.lead, body='Follow up next week', created_by=self.user)
        LeadNote.objects.create(lead=self.lead, body='Sent intro deck', created_by=self.user)
        url = f'/api/v1/{self.workspace.id}/leads/export/'
        resp = self.client.get(url)
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        import csv
        from io import StringIO

        parsed = list(csv.DictReader(StringIO(resp.content.decode('utf-8-sig'))))
        self.assertEqual(parsed[0]['Notes'], 'Follow up next week | Sent intro deck')

    def test_export_includes_custom_field_column(self):
        CustomField.objects.create(
            workspace=self.workspace,
            category='lead',
            name='budget',
            label='Budget',
            type='short_text',
        )
        url = f'/api/v1/{self.workspace.id}/leads/export/'
        resp = self.client.get(url)
        body = resp.content.decode('utf-8-sig')
        self.assertIn('Budget', body)
        self.assertIn('Enterprise', body)

    def test_export_respects_status_filter(self):
        other_person = Person.objects.create(
            primary_email='bob@example.com',
            full_name='Bob Other',
        )
        Lead.objects.create(
            workspace=self.workspace,
            event=self.event,
            person=other_person,
            source='manual',
            first_name='Bob',
            last_name='Other',
            email='bob@example.com',
            status='new',
            captured_by=self.user,
        )
        url = f'/api/v1/{self.workspace.id}/leads/export/?status=qualified'
        resp = self.client.get(url)
        body = resp.content.decode('utf-8-sig')
        self.assertIn('alice@example.com', body)
        self.assertNotIn('bob@example.com', body)

    def test_export_selected_ids_only(self):
        other_person = Person.objects.create(
            primary_email='bob@example.com',
            full_name='Bob Other',
        )
        other_lead = Lead.objects.create(
            workspace=self.workspace,
            event=self.event,
            person=other_person,
            source='manual',
            first_name='Bob',
            last_name='Other',
            email='bob@example.com',
            captured_by=self.user,
        )
        url = (
            f'/api/v1/{self.workspace.id}/leads/export/'
            f'?ids={self.lead.id}'
        )
        resp = self.client.get(url)
        body = resp.content.decode('utf-8-sig')
        self.assertIn('alice@example.com', body)
        self.assertNotIn('bob@example.com', body)
        self.assertNotIn(str(other_lead.id), body)

    def test_export_post_selected_ids(self):
        other_person = Person.objects.create(
            primary_email='bob@example.com',
            full_name='Bob Other',
        )
        other_lead = Lead.objects.create(
            workspace=self.workspace,
            event=self.event,
            person=other_person,
            source='manual',
            first_name='Bob',
            last_name='Other',
            email='bob@example.com',
            captured_by=self.user,
        )
        url = f'/api/v1/{self.workspace.id}/leads/export/'
        resp = self.client.post(
            url,
            {'lead_ids': [str(self.lead.id), str(other_lead.id)]},
            format='json',
        )
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        body = resp.content.decode('utf-8-sig')
        data_lines = [line for line in body.strip().splitlines()[1:] if line.strip()]
        self.assertEqual(len(data_lines), 2)
        self.assertIn('alice@example.com', body)
        self.assertIn('bob@example.com', body)
