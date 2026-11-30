import json
import hashlib
import hmac
from unittest.mock import patch

from django.test import TestCase
from django.urls import reverse
from django.conf import settings

from rest_framework import status
from rest_framework.test import APIClient

from apps.workspaces.models import Workspace
from apps.events.models import Event, EventInvitation
from apps.forms.models import Form
from apps.whatsapp.signals import form_submitted, rsvp_accepted


from django.contrib.auth import get_user_model

User = get_user_model()

class WhatsAppCampaignSignalsTest(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create(email='test@example.com')
        self.workspace = Workspace.objects.create(name='Test Workspace', owner=self.user)
        self.event = Event.objects.create(
            workspace=self.workspace,
            owner=self.user,
            name='Test Event',
            start_datetime='2025-01-01T10:00:00Z',
            end_datetime='2025-01-01T11:00:00Z',
        )
        self.form = Form.objects.create(
            workspace=self.workspace,
            name='Test Form',
            status='published',
            settings={'default_event_id': str(self.event.id)}
        )

    @patch('apps.whatsapp.signals.form_submitted.send')
    @patch('apps.forms.services.event_registration.finalize_event_registration')
    def test_form_submitted_signal_fires(self, mock_finalize, mock_send):
        from unittest.mock import Mock
        mock_lead = Mock()
        mock_lead.phone = '+1234567890'
        mock_finalize.return_value = (mock_lead, None)
        
        url = reverse('public-form-submit', kwargs={'form_id': self.form.id})
        payload = {
            'data': {'email': 'test@example.com', 'first_name': 'Test', 'phone': '+1234567890'}
        }
        response = self.client.post(url, payload, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        
        # Verify the signal was called
        self.assertTrue(mock_send.called)
        
        # We can extract the kwargs the signal was called with
        kwargs = mock_send.call_args[1]
        self.assertIn('submission', kwargs)
        self.assertIn('lead', kwargs)
        self.assertEqual(kwargs['submission'].data['email'], 'test@example.com')

    @patch('apps.whatsapp.signals.form_submitted.send')
    @patch('apps.forms.services.event_registration.finalize_event_registration')
    def test_form_submitted_signal_no_phone_does_not_fire(self, mock_finalize, mock_send):
        from unittest.mock import Mock
        mock_lead = Mock()
        # The guard reads `whatsapp_number`, not `phone` — a lead that gave only
        # a WhatsApp number has a blank `phone` and must still enrol. A bare
        # Mock answers every attribute truthily, so both have to be cleared for
        # this to be a lead with no reachable number at all.
        mock_lead.phone = None
        mock_lead.whatsapp_number = ''
        mock_finalize.return_value = (mock_lead, None)
        
        url = reverse('public-form-submit', kwargs={'form_id': self.form.id})
        payload = {
            'data': {'email': 'nophone@example.com', 'first_name': 'Test'}
        }
        response = self.client.post(url, payload, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        
        # Verify the signal was NOT called
        self.assertFalse(mock_send.called)

    @patch('apps.whatsapp.signals.rsvp_accepted.send')
    @patch('apps.whatsapp.services.meta_api.send_whatsapp_message')
    @patch('apps.whatsapp.api.views.verify_signature', return_value=True)
    def test_rsvp_accepted_signal_fires(self, mock_verify, mock_send_whatsapp, mock_send_signal):
        # Create an event invitation
        invite = EventInvitation.objects.create(
            event=self.event,
            phone='+1234567890',
            name='RSVP Test',
            status='pending',
            last_message_id='wamid.12345'
        )
        
        # Simulate an Accept webhook payload
        payload = {
            "entry": [{
                "changes": [{
                    "value": {
                        "messages": [{
                            "type": "button",
                            "button": {
                                "payload": "accept"
                            },
                            "context": {
                                "id": "wamid.12345"
                            }
                        }]
                    }
                }]
            }]
        }
        
        url = reverse('whatsapp-webhook')
        response = self.client.post(
            url, 
            payload, 
            format='json',
            HTTP_X_HUB_SIGNATURE_256='sha256=dummy_signature'
        )
            
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        
        # Verify invite status was updated
        invite.refresh_from_db()
        self.assertEqual(invite.status, 'accepted')
        
        # Verify the signal was called
        self.assertTrue(mock_send_signal.called)
        kwargs = mock_send_signal.call_args[1]
        self.assertEqual(kwargs['invite'], invite)

    @patch('apps.whatsapp.signals.rsvp_accepted.send')
    @patch('apps.whatsapp.services.meta_api.send_whatsapp_message')
    @patch('apps.whatsapp.api.views.verify_signature', return_value=True)
    def test_rsvp_accepted_signal_duplicate_does_not_fire(self, mock_verify, mock_send_whatsapp, mock_send_signal):
        # Create an event invitation that is ALREADY accepted
        invite = EventInvitation.objects.create(
            event=self.event,
            phone='+1234567890',
            name='RSVP Test Duplicate',
            status='accepted',
            last_message_id='wamid.67890'
        )
        
        # Simulate an Accept webhook payload
        payload = {
            "entry": [{
                "changes": [{
                    "value": {
                        "messages": [{
                            "type": "button",
                            "button": {
                                "payload": "accept"
                            },
                            "context": {
                                "id": "wamid.67890"
                            }
                        }]
                    }
                }]
            }]
        }
        
        url = reverse('whatsapp-webhook')
        response = self.client.post(
            url, 
            payload, 
            format='json',
            HTTP_X_HUB_SIGNATURE_256='sha256=dummy_signature'
        )
            
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        
        # Verify the signal was NOT called
        self.assertFalse(mock_send_signal.called)
