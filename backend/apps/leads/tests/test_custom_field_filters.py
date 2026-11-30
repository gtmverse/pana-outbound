"""Tests for lead list custom field filters."""

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from apps.custom_fields.models import CustomField
from apps.events.models import Event
from apps.leads.models import Lead, Person
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class LeadCustomFieldFilterTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            email='cf-filter-leads@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(name='CF Filter WS')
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
        CustomField.objects.create(
            workspace=self.workspace,
            category='lead',
            name='tier',
            label='Tier',
            type='single_select',
            options=['Gold', 'Silver'],
        )
        self.person_a = Person.objects.create(
            primary_email='gold@example.com',
            full_name='Gold Lead',
        )
        self.person_b = Person.objects.create(
            primary_email='silver@example.com',
            full_name='Silver Lead',
        )
        Lead.objects.create(
            workspace=self.workspace,
            event=self.event,
            person=self.person_a,
            source='form',
            first_name='Gold',
            last_name='Lead',
            display_name='Gold Lead',
            email='gold@example.com',
            status='qualified',
            captured_by=self.user,
            custom_fields_data={'tier': 'Gold'},
        )
        Lead.objects.create(
            workspace=self.workspace,
            event=self.event,
            person=self.person_b,
            source='form',
            first_name='Silver',
            last_name='Lead',
            display_name='Silver Lead',
            email='silver@example.com',
            status='qualified',
            captured_by=self.user,
            custom_fields_data={'tier': 'Silver'},
        )
        self.client.force_authenticate(user=self.user)

    def test_list_filters_by_custom_field(self):
        url = f'/api/v1/{self.workspace.id}/leads/'
        resp = self.client.get(url, {'cf_tier': 'Gold'})
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        emails = [row['email'] for row in resp.data['results']]
        self.assertEqual(emails, ['gold@example.com'])

    def test_export_respects_custom_field_filter(self):
        url = f'/api/v1/{self.workspace.id}/leads/export/'
        resp = self.client.get(url, {'cf_tier': 'Silver'})
        self.assertEqual(resp.status_code, status.HTTP_200_OK)
        body = resp.content.decode('utf-8-sig')
        self.assertIn('silver@example.com', body)
        self.assertNotIn('gold@example.com', body)
