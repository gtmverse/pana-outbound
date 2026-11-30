"""Tests for lead list created_at date range filters."""

from datetime import datetime

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient

from apps.events.models import Event
from apps.leads.models import Lead, Person
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()


class LeadCreatedDateFilterTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(
            email='lead-date-filter@test.com',
            password='secret123',
        )
        self.workspace = Workspace.objects.create(name='Date Filter WS')
        WorkspaceMembership.objects.create(
            workspace=self.workspace,
            user=self.user,
            is_active=True,
        )
        self.event = Event.objects.create(
            workspace=self.workspace,
            name='Filter Summit',
            owner=self.user,
            start_date='2026-06-01',
            end_date='2026-06-02',
        )
        self.person_old = Person.objects.create(
            primary_email='old@example.com',
            full_name='Old Lead',
        )
        self.person_new = Person.objects.create(
            primary_email='new@example.com',
            full_name='New Lead',
        )
        self.old_lead = Lead.objects.create(
            workspace=self.workspace,
            event=self.event,
            person=self.person_old,
            source='manual',
            first_name='Old',
            last_name='Lead',
            display_name='Old Lead',
            email='old@example.com',
            status='new',
            captured_by=self.user,
        )
        self.new_lead = Lead.objects.create(
            workspace=self.workspace,
            event=self.event,
            person=self.person_new,
            source='manual',
            first_name='New',
            last_name='Lead',
            display_name='New Lead',
            email='new@example.com',
            status='new',
            captured_by=self.user,
        )
        old_ts = timezone.make_aware(datetime(2026, 1, 10, 12, 0, 0))
        new_ts = timezone.make_aware(datetime(2026, 2, 15, 12, 0, 0))
        Lead.objects.filter(pk=self.old_lead.pk).update(
            created_at=old_ts,
            updated_at=old_ts,
        )
        Lead.objects.filter(pk=self.new_lead.pk).update(
            created_at=new_ts,
            updated_at=new_ts,
        )
        self.client.force_authenticate(user=self.user)
        self.url = f'/v1/{self.workspace.id}/leads/'

    def test_created_from_filters_out_older_leads(self):
        response = self.client.get(self.url, {'created_from': '2026-02-01'})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        emails = {row['email'] for row in response.data['results']}
        self.assertEqual(emails, {'new@example.com'})

    def test_created_to_filters_out_newer_leads(self):
        response = self.client.get(self.url, {'created_to': '2026-01-31'})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        emails = {row['email'] for row in response.data['results']}
        self.assertEqual(emails, {'old@example.com'})

    def test_created_date_range_is_inclusive(self):
        response = self.client.get(
            self.url,
            {'created_from': '2026-01-10', 'created_to': '2026-02-15'},
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        emails = {row['email'] for row in response.data['results']}
        self.assertEqual(emails, {'old@example.com', 'new@example.com'})
