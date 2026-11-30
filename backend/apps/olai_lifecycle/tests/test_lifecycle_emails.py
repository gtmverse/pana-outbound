"""Olai lifecycle emails: signals, eligibility, duplicate prevention, HubSpot dispatch."""

import datetime as dt
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.olai_lifecycle import tasks
from apps.olai_lifecycle.models import LifecycleEmailSend, ProductSignal
from apps.olai_lifecycle.services import hubspot_client as hubspot
from apps.olai_lifecycle.services.dispatch import RECONCILE_GRACE, process_send, queue_send
from apps.olai_lifecycle.services.signals import (
    record_billing_signals,
    record_signal,
)
from apps.onboarding.models import OnboardingSession
from apps.workspaces.models import Workspace, WorkspaceMembership

User = get_user_model()

WELCOME_FORM = 'ff921344-608a-4f3d-8e70-dc3eac92ff7d'
REMINDER_FORM = '4cdf41d2-8553-4cb4-9538-a7c085b54127'

LIVE = dict(
    OLAI_LIFECYCLE_EMAILS_ENABLED=True,
    OLAI_LIFECYCLE_CUTOFF='2020-01-01T00:00:00Z',
    HUBSPOT_PANA_PRIVATE_APP_TOKEN='pat-test',
    INDIVIDUAL_FRONTEND_URL='https://olai.pana.space',
    # These tests cover the paid-signup (paywall) flow; see FreePlanLifecycleTests.
    OLAI_FREE_PLAN_ENABLED=False,
)

GET_CONTACT = 'apps.olai_lifecycle.services.hubspot_client.get_contact'
SUBMIT_FORM = 'apps.olai_lifecycle.services.hubspot_client.submit_form'
UPSERT = 'apps.olai_lifecycle.services.hubspot_client.upsert_contact'
FIND_SUBMISSION = 'apps.olai_lifecycle.services.hubspot_client.form_submission_exists'


def later(hours):
    return timezone.now() + dt.timedelta(hours=hours)


@override_settings(**LIVE)
class LifecycleTestBase(TestCase):
    _n = 0

    def make_olai_user(
        self,
        *,
        email=None,
        status='',
        trial_end=None,
        onboarding_complete=False,
        card_done=False,
        first_entry=False,
        segment='individual',
    ):
        LifecycleTestBase._n += 1
        user = User.objects.create_user(
            email=email or f'olai{LifecycleTestBase._n}@gmail.com',
            password='secret123',
            name='Ola Person',
            metadata={'plan_segment': segment, 'first_name': 'Ola'},
        )
        ws = Workspace.objects.create(
            name='Olai WS',
            plan_segment=segment,
            metadata={'plan_segment': segment},
            subscription_status=status,
            subscription_trial_end=trial_end,
            owner=user,
        )
        WorkspaceMembership.objects.create(workspace=ws, user=user, role='admin', is_active=True)
        OnboardingSession.objects.create(
            user=user,
            company_name='Co',
            is_completed=onboarding_complete,
        )
        record_signal(user, ProductSignal.SIGNUP_COMPLETED, source='email')
        if card_done:
            record_signal(user, ProductSignal.ONBOARDING_CARD_STEP_DONE)
        if first_entry:
            record_signal(user, ProductSignal.FIRST_PRODUCT_ENTRY)
        return user, ws

    def activate(self, user, ws, *, status='active'):
        """User finishes onboarding, pays (or trials) and opens the product."""
        ws.subscription_status = status
        ws.subscription_trial_end = later(24 * 7) if status == 'trialing' else None
        ws.save(update_fields=['subscription_status', 'subscription_trial_end'])
        record_billing_signals(ws, source='stripe')
        OnboardingSession.objects.filter(user=user).update(is_completed=True)
        record_signal(user, ProductSignal.ONBOARDING_COMPLETED)
        record_signal(user, ProductSignal.FIRST_PRODUCT_ENTRY)

    def run_reminder(self, user, *, hours=25, contact=None, submit_side_effect=None):
        send, _ = queue_send(user, LifecycleEmailSend.INCOMPLETE_SIGNUP)
        with patch(GET_CONTACT, return_value=contact) as get_contact, patch(
            SUBMIT_FORM, side_effect=submit_side_effect
        ) as submit:
            status = process_send(send.pk, now=later(hours))
        send.refresh_from_db()
        return send, status, submit, get_contact


class IncompleteSignupReminderTests(LifecycleTestBase):
    def test_abandoned_onboarding_resumes_at_card_step(self):
        user, _ = self.make_olai_user()
        send, status, submit, _ = self.run_reminder(user)

        self.assertEqual(status, LifecycleEmailSend.SUBMITTED)
        submit.assert_called_once()
        form_id, fields = submit.call_args.args
        self.assertEqual(form_id, REMINDER_FORM)
        # The form takes only the email; no password, token or handoff code.
        self.assertEqual(fields, {'email': user.email})
        self.assertEqual(
            submit.call_args.kwargs['page_uri'], 'https://olai.pana.space/onboarding'
        )
        self.assertEqual(send.resume_step, 'onboarding')
        self.assertIn('next=%2Fonboarding%3Fstep%3D1', send.resume_url)

    def test_abandoned_payment_resumes_at_payment_step(self):
        user, _ = self.make_olai_user(card_done=True)
        send, status, _, _ = self.run_reminder(user)
        self.assertEqual(status, LifecycleEmailSend.SUBMITTED)
        self.assertEqual(send.resume_step, 'payment')
        self.assertIn('next=%2Fonboarding%3Fstep%3D2', send.resume_url)

    def test_payment_page_visit_alone_is_not_payment(self):
        # Checkout opened but not paid (Stripe "incomplete") is not access.
        user, _ = self.make_olai_user(card_done=True, status='incomplete')
        send, status, _, _ = self.run_reminder(user)
        self.assertEqual(status, LifecycleEmailSend.SUBMITTED)
        self.assertEqual(send.resume_step, 'payment')

    def test_completed_before_24h_is_suppressed(self):
        user, ws = self.make_olai_user()
        self.activate(user, ws)
        send, status, submit, _ = self.run_reminder(user)
        self.assertEqual(status, LifecycleEmailSend.SUPPRESSED)
        self.assertEqual(send.reason, 'activated')
        submit.assert_not_called()

    def test_valid_trial_with_onboarding_done_gets_no_reminder(self):
        user, ws = self.make_olai_user()
        self.activate(user, ws, status='trialing')
        send, status, submit, _ = self.run_reminder(user)
        self.assertEqual(send.reason, 'activated')
        submit.assert_not_called()

    def test_valid_trial_with_onboarding_unfinished_resumes_onboarding(self):
        user, _ = self.make_olai_user(status='trialing', trial_end=later(24 * 7))
        send, status, _, _ = self.run_reminder(user)
        self.assertEqual(status, LifecycleEmailSend.SUBMITTED)
        self.assertEqual(send.resume_step, 'onboarding')

    def test_expired_trial_resumes_at_payment(self):
        user, _ = self.make_olai_user(
            status='trialing', trial_end=later(1), onboarding_complete=True
        )
        send, status, _, _ = self.run_reminder(user, hours=25)
        self.assertEqual(status, LifecycleEmailSend.SUBMITTED)
        self.assertEqual(send.resume_step, 'payment')

    def test_not_due_before_24_hours_is_rescheduled(self):
        user, _ = self.make_olai_user()
        send, status, submit, _ = self.run_reminder(user, hours=23)
        self.assertEqual(status, LifecycleEmailSend.PENDING)
        self.assertEqual(send.next_attempt_at, user.created_at + dt.timedelta(hours=24))
        submit.assert_not_called()

    def test_window_passed_is_suppressed(self):
        user, _ = self.make_olai_user()
        send, _, submit, _ = self.run_reminder(user, hours=80)
        self.assertEqual(send.reason, 'reminder_window_passed')
        submit.assert_not_called()

    def test_no_signup_consent_record_does_not_suppress(self):
        # The signup checkbox is gone; eligibility follows the signup policy
        # and HubSpot's subscription status, not a local consent row.
        user, _ = self.make_olai_user()
        _, status, submit, _ = self.run_reminder(user, contact={'hs_email_optout': 'false'})
        self.assertEqual(status, LifecycleEmailSend.SUBMITTED)
        submit.assert_called_once()

    def test_new_contact_not_yet_in_hubspot_is_eligible(self):
        user, _ = self.make_olai_user()
        _, status, _, _ = self.run_reminder(user, contact=None)
        self.assertEqual(status, LifecycleEmailSend.SUBMITTED)

    def test_hubspot_unsubscribed_is_suppressed(self):
        user, _ = self.make_olai_user()
        send, _, submit, _ = self.run_reminder(user, contact={'hs_email_optout': 'true'})
        self.assertEqual(send.reason, 'hubspot_unsubscribed')
        submit.assert_not_called()

    @override_settings(OLAI_LIFECYCLE_CUTOFF='2999-01-01T00:00:00Z')
    def test_accounts_before_release_cutoff_are_excluded(self):
        user, _ = self.make_olai_user()
        send, _, submit, _ = self.run_reminder(user)
        self.assertEqual(send.reason, 'before_release_cutoff')
        submit.assert_not_called()

    def test_switched_to_team_is_excluded(self):
        user, ws = self.make_olai_user()
        ws.metadata = {'plan_segment': 'team'}
        ws.save(update_fields=['metadata'])
        send, _, submit, _ = self.run_reminder(user)
        self.assertEqual(send.reason, 'not_olai')
        submit.assert_not_called()

    def test_invited_member_without_olai_signup_is_excluded(self):
        user, _ = self.make_olai_user()
        ProductSignal.objects.filter(user=user, signal_type=ProductSignal.SIGNUP_COMPLETED).delete()
        send, _, submit, _ = self.run_reminder(user)
        self.assertEqual(send.reason, 'no_olai_signup')
        submit.assert_not_called()

    @override_settings(HUBSPOT_PANA_PRIVATE_APP_TOKEN='')
    def test_waits_for_hubspot_auth_without_sending(self):
        user, _ = self.make_olai_user()
        send, status, submit, get_contact = self.run_reminder(user)
        self.assertEqual(status, LifecycleEmailSend.PENDING)
        self.assertEqual(send.reason, 'awaiting_config')
        submit.assert_not_called()
        get_contact.assert_not_called()

    def test_work_email_gets_same_treatment_as_personal(self):
        user, _ = self.make_olai_user(email='sam@acme-industries.com')
        _, status, submit, _ = self.run_reminder(user)
        self.assertEqual(status, LifecycleEmailSend.SUBMITTED)
        self.assertEqual(submit.call_args.args[1], {'email': 'sam@acme-industries.com'})


class WelcomeEmailTests(LifecycleTestBase):
    def test_successful_activation_submits_welcome_once(self):
        user, ws = self.make_olai_user()
        self.activate(user, ws)
        with patch(GET_CONTACT, return_value=None), patch(SUBMIT_FORM) as submit:
            tasks.evaluate_welcome(str(user.pk))
            tasks.evaluate_welcome(str(user.pk))
            tasks.process_lifecycle_emails()

        submit.assert_called_once()
        self.assertEqual(submit.call_args.args, (WELCOME_FORM, {'email': user.email}))
        send = LifecycleEmailSend.objects.get(user=user, email_type=LifecycleEmailSend.WELCOME)
        self.assertEqual(send.status, LifecycleEmailSend.SUBMITTED)

    def test_welcome_suppressed_for_hubspot_unsubscribed_contact(self):
        user, ws = self.make_olai_user()
        self.activate(user, ws)
        with patch(GET_CONTACT, return_value={'hs_email_optout': 'true'}), patch(SUBMIT_FORM) as submit:
            tasks.evaluate_welcome(str(user.pk))
        submit.assert_not_called()
        send = LifecycleEmailSend.objects.get(user=user, email_type=LifecycleEmailSend.WELCOME)
        self.assertEqual((send.status, send.reason), ('suppressed', 'hubspot_unsubscribed'))

    def test_submission_never_sends_legal_consent(self):
        user, ws = self.make_olai_user()
        self.activate(user, ws)
        with patch(GET_CONTACT, return_value=None), patch(SUBMIT_FORM) as submit:
            tasks.evaluate_welcome(str(user.pk))
        self.assertNotIn('legal_consent', submit.call_args.kwargs)

    def test_valid_trial_counts_as_access_for_welcome(self):
        user, ws = self.make_olai_user()
        self.activate(user, ws, status='trialing')
        with patch(GET_CONTACT, return_value=None), patch(SUBMIT_FORM) as submit:
            tasks.evaluate_welcome(str(user.pk))
        submit.assert_called_once()

    def test_no_welcome_without_first_product_entry(self):
        user, _ = self.make_olai_user(status='active', onboarding_complete=True)
        with patch(SUBMIT_FORM) as submit:
            tasks.evaluate_welcome(str(user.pk))
        submit.assert_not_called()
        self.assertFalse(LifecycleEmailSend.objects.filter(user=user).exists())

    def test_no_welcome_without_access(self):
        user, _ = self.make_olai_user(onboarding_complete=True, first_entry=True)
        with patch(SUBMIT_FORM) as submit:
            tasks.evaluate_welcome(str(user.pk))
        submit.assert_not_called()

    def test_reminder_then_welcome_when_user_completes_later(self):
        user, ws = self.make_olai_user(card_done=True)
        reminder, status, _, _ = self.run_reminder(user)
        self.assertEqual(status, LifecycleEmailSend.SUBMITTED)

        self.activate(user, ws)
        with patch(GET_CONTACT, return_value=None), patch(SUBMIT_FORM) as submit:
            tasks.evaluate_welcome(str(user.pk))
            tasks.process_lifecycle_emails()
        submit.assert_called_once()
        self.assertEqual(submit.call_args.args[0], WELCOME_FORM)
        self.assertEqual(
            sorted(LifecycleEmailSend.objects.filter(user=user).values_list('email_type', 'status')),
            [('incomplete_signup', 'submitted'), ('welcome', 'submitted')],
        )

    def test_completed_before_24h_gets_welcome_only(self):
        user, ws = self.make_olai_user()
        self.activate(user, ws)
        User.objects.filter(pk=user.pk).update(created_at=timezone.now() - dt.timedelta(hours=25))
        with patch(GET_CONTACT, return_value=None), patch(SUBMIT_FORM) as submit:
            tasks.evaluate_welcome(str(user.pk))
            tasks.process_lifecycle_emails()
        self.assertEqual([c.args[0] for c in submit.call_args_list], [WELCOME_FORM])
        reminder = LifecycleEmailSend.objects.get(
            user=user, email_type=LifecycleEmailSend.INCOMPLETE_SIGNUP
        )
        self.assertEqual((reminder.status, reminder.reason), ('suppressed', 'activated'))

    def test_first_product_entry_endpoint_requires_activation(self):
        user, ws = self.make_olai_user()
        client = APIClient()
        client.force_authenticate(user=user)
        url = '/api/v1/olai-lifecycle/first-product-entry/'

        resp = client.post(url, {}, format='json')
        self.assertEqual(resp.data, {'recorded': False, 'reason': 'onboarding_incomplete'})

        OnboardingSession.objects.filter(user=user).update(is_completed=True)
        ws.subscription_status = 'active'
        ws.save(update_fields=['subscription_status'])
        for _ in range(3):  # page refreshes
            resp = client.post(url, {}, format='json')
            self.assertTrue(resp.data['recorded'])
        self.assertEqual(
            ProductSignal.objects.filter(
                user=user, signal_type=ProductSignal.FIRST_PRODUCT_ENTRY
            ).count(),
            1,
        )


@override_settings(OLAI_FREE_PLAN_ENABLED=True)
class FreePlanLifecycleTests(LifecycleTestBase):
    """Free plan: no payment step, so nothing nudges the user to pay."""

    def test_card_done_resumes_onboarding_not_payment(self):
        user, _ = self.make_olai_user(card_done=True)
        send, status, _, _ = self.run_reminder(user)
        self.assertEqual(status, LifecycleEmailSend.SUBMITTED)
        self.assertEqual(send.resume_step, 'onboarding')

    def test_unpaid_completed_user_gets_no_reminder(self):
        user, _ = self.make_olai_user(onboarding_complete=True)
        send, _, submit, _ = self.run_reminder(user)
        self.assertEqual(send.reason, 'activated')
        submit.assert_not_called()

    def test_unpaid_completed_user_gets_welcome(self):
        user, _ = self.make_olai_user(onboarding_complete=True, first_entry=True)
        with patch(GET_CONTACT, return_value=None), patch(SUBMIT_FORM) as submit:
            tasks.evaluate_welcome(str(user.pk))
        submit.assert_called_once()

    def test_first_product_entry_recorded_without_payment(self):
        user, _ = self.make_olai_user(onboarding_complete=True)
        client = APIClient()
        client.force_authenticate(user=user)
        resp = client.post('/api/v1/olai-lifecycle/first-product-entry/', {}, format='json')
        self.assertTrue(resp.data['recorded'])


class ResumeStageTests(LifecycleTestBase):
    def onboarding_resume_step(self, user):
        client = APIClient()
        client.force_authenticate(user=user)
        return client.get('/api/v1/onboarding/').data['olai_resume_step']

    def test_onboarding_api_reports_unfinished_stage(self):
        user, ws = self.make_olai_user()
        self.assertEqual(self.onboarding_resume_step(user), 'onboarding')

        record_signal(user, ProductSignal.ONBOARDING_CARD_STEP_DONE)
        self.assertEqual(self.onboarding_resume_step(user), 'payment')

        self.activate(user, ws)
        self.assertEqual(self.onboarding_resume_step(user), '')

    def test_card_step_progress_endpoint(self):
        user, _ = self.make_olai_user()
        client = APIClient()
        client.force_authenticate(user=user)
        url = '/api/v1/olai-lifecycle/onboarding-progress/'
        self.assertEqual(client.post(url, {'step': 'bogus'}, format='json').status_code, 400)
        for _ in range(2):
            self.assertTrue(client.post(url, {'step': 'card_done'}, format='json').data['recorded'])
        self.assertEqual(
            ProductSignal.objects.filter(
                user=user, signal_type=ProductSignal.ONBOARDING_CARD_STEP_DONE
            ).count(),
            1,
        )


class BillingSignalTests(LifecycleTestBase):
    def test_trial_is_not_recorded_as_payment_confirmed(self):
        user, ws = self.make_olai_user(status='trialing', trial_end=later(24 * 7))
        record_billing_signals(ws, source='stripe')
        types = set(ProductSignal.objects.filter(user=user).values_list('signal_type', flat=True))
        self.assertIn(ProductSignal.TRIAL_STARTED, types)
        self.assertNotIn(ProductSignal.PAYMENT_CONFIRMED, types)

    def test_repeated_provider_events_record_payment_once(self):
        user, ws = self.make_olai_user(status='active')
        for _ in range(3):
            record_billing_signals(ws, source='stripe')
        record_billing_signals(ws, source='revenuecat')
        signals = ProductSignal.objects.filter(user=user, signal_type=ProductSignal.PAYMENT_CONFIRMED)
        self.assertEqual(signals.count(), 1)
        self.assertEqual(signals.get().source, 'stripe')

    def test_stripe_webhook_replay_records_once(self):
        from apps.billing.webhooks import handle_stripe_event

        user, ws = self.make_olai_user()
        event = {
            'id': 'evt_test_olai_1',
            'type': 'customer.subscription.updated',
            'data': {'object': {
                'id': 'sub_1',
                'status': 'active',
                'customer': 'cus_1',
                'metadata': {'workspace_id': str(ws.pk)},
                'items': {'data': []},
            }},
        }
        handle_stripe_event(event)
        handle_stripe_event(event)
        self.assertEqual(
            ProductSignal.objects.filter(user=user, signal_type=ProductSignal.PAYMENT_CONFIRMED).count(),
            1,
        )

    def test_team_workspace_records_nothing(self):
        user, ws = self.make_olai_user(status='active', segment='team')
        record_billing_signals(ws, source='stripe')
        self.assertFalse(ProductSignal.objects.filter(user=user).exists())


class DuplicatePreventionTests(LifecycleTestBase):
    def test_repeated_signal_events_store_one_row(self):
        user, _ = self.make_olai_user()
        first = record_signal(user, ProductSignal.ONBOARDING_STARTED)
        again = record_signal(user, ProductSignal.ONBOARDING_STARTED)
        self.assertEqual(first.pk, again.pk)
        self.assertEqual(
            ProductSignal.objects.filter(user=user, signal_type=ProductSignal.ONBOARDING_STARTED).count(),
            1,
        )

    def test_retrying_a_submitted_record_does_not_resubmit(self):
        user, _ = self.make_olai_user()
        send, _, _, _ = self.run_reminder(user)
        with patch(GET_CONTACT, return_value=None), patch(SUBMIT_FORM) as submit_again:
            self.assertEqual(process_send(send.pk, now=later(26)), LifecycleEmailSend.SUBMITTED)
        submit_again.assert_not_called()

    def test_sweep_queues_one_reminder_per_user(self):
        user, _ = self.make_olai_user()
        User.objects.filter(pk=user.pk).update(created_at=timezone.now() - dt.timedelta(hours=25))
        with patch(GET_CONTACT, return_value=None), patch(SUBMIT_FORM) as submit:
            tasks.process_lifecycle_emails()
            tasks.process_lifecycle_emails()
        submit.assert_called_once()
        self.assertEqual(LifecycleEmailSend.objects.filter(user=user).count(), 1)

    def test_in_flight_claim_is_not_submitted_twice(self):
        user, _ = self.make_olai_user()
        send, _ = queue_send(user, LifecycleEmailSend.INCOMPLETE_SIGNUP)
        now = later(25)
        LifecycleEmailSend.objects.filter(pk=send.pk).update(
            status=LifecycleEmailSend.DISPATCHING, dispatched_at=now
        )
        with patch(GET_CONTACT) as get_contact, patch(SUBMIT_FORM) as submit:
            process_send(send.pk, now=now + dt.timedelta(minutes=1))
        submit.assert_not_called()
        get_contact.assert_not_called()

    def test_timeout_reconciled_from_form_submissions_without_resubmit(self):
        user, _ = self.make_olai_user()
        send, status, submit, _ = self.run_reminder(
            user, submit_side_effect=hubspot.HubSpotAmbiguous('read timeout')
        )
        self.assertEqual(status, LifecycleEmailSend.UNKNOWN)
        submit.assert_called_once()

        with patch(FIND_SUBMISSION, return_value=True) as find, patch(
            GET_CONTACT
        ), patch(SUBMIT_FORM) as resubmit:
            status = process_send(send.pk, now=send.dispatched_at + RECONCILE_GRACE)
        self.assertEqual(status, LifecycleEmailSend.SUBMITTED)
        resubmit.assert_not_called()
        self.assertEqual(find.call_args.args, (REMINDER_FORM, user.email))
        send.refresh_from_db()
        self.assertEqual(send.reason, 'reconciled')

    def test_timeout_waits_for_grace_then_retries_once(self):
        user, _ = self.make_olai_user()
        send, _, _, _ = self.run_reminder(
            user, submit_side_effect=hubspot.HubSpotAmbiguous('read timeout')
        )
        first_dispatch = send.dispatch_id

        # Too early to conclude: no resubmit yet.
        LifecycleEmailSend.objects.filter(pk=send.pk).update(next_attempt_at=None)
        with patch(FIND_SUBMISSION, return_value=False), patch(SUBMIT_FORM) as early:
            process_send(send.pk, now=send.dispatched_at + dt.timedelta(minutes=1))
        early.assert_not_called()

        # Grace passed, form has no such submission: submit again, new dispatch id.
        with patch(FIND_SUBMISSION, return_value=False), patch(
            GET_CONTACT, return_value=None
        ), patch(SUBMIT_FORM) as retry:
            status = process_send(send.pk, now=send.dispatched_at + RECONCILE_GRACE)
        self.assertEqual(status, LifecycleEmailSend.SUBMITTED)
        retry.assert_called_once()
        send.refresh_from_db()
        self.assertNotEqual(send.dispatch_id, first_dispatch)
        self.assertEqual(send.attempts, 2)

    def test_reconcile_lookup_failure_defers_without_resubmit(self):
        user, _ = self.make_olai_user()
        send, _, _, _ = self.run_reminder(
            user, submit_side_effect=hubspot.HubSpotAmbiguous('read timeout')
        )
        with patch(FIND_SUBMISSION, side_effect=hubspot.HubSpotAmbiguous('503')), patch(
            SUBMIT_FORM
        ) as submit:
            status = process_send(send.pk, now=send.dispatched_at + RECONCILE_GRACE)
        self.assertEqual(status, LifecycleEmailSend.UNKNOWN)
        submit.assert_not_called()

    def test_retry_after_timeout_rechecks_eligibility(self):
        user, ws = self.make_olai_user()
        send, _, _, _ = self.run_reminder(
            user, submit_side_effect=hubspot.HubSpotAmbiguous('read timeout')
        )
        self.activate(user, ws)  # finished setup while we were unsure
        with patch(FIND_SUBMISSION, return_value=False), patch(
            GET_CONTACT, return_value=None
        ), patch(SUBMIT_FORM) as submit:
            status = process_send(send.pk, now=send.dispatched_at + RECONCILE_GRACE)
        self.assertEqual(status, LifecycleEmailSend.SUPPRESSED)
        submit.assert_not_called()

    def test_contact_lookup_failure_defers_without_sending(self):
        user, _ = self.make_olai_user()
        send, _ = queue_send(user, LifecycleEmailSend.INCOMPLETE_SIGNUP)
        with patch(GET_CONTACT, side_effect=hubspot.HubSpotAmbiguous('503')), patch(SUBMIT_FORM) as submit:
            status = process_send(send.pk, now=later(25))
        self.assertEqual(status, LifecycleEmailSend.PENDING)
        submit.assert_not_called()

    def test_rejected_submission_is_failed_not_retried(self):
        user, _ = self.make_olai_user()
        send, status, _, _ = self.run_reminder(
            user, submit_side_effect=hubspot.HubSpotRejected('bad form')
        )
        self.assertEqual(status, LifecycleEmailSend.FAILED)
        with patch(GET_CONTACT) as get_contact, patch(SUBMIT_FORM) as submit:
            process_send(send.pk, now=later(30))
        submit.assert_not_called()
        get_contact.assert_not_called()

    def test_rate_limited_submission_retries_later(self):
        user, _ = self.make_olai_user()
        send, status, _, _ = self.run_reminder(
            user, submit_side_effect=hubspot.HubSpotRetryable('429')
        )
        self.assertEqual(status, LifecycleEmailSend.PENDING)
        self.assertIsNotNone(send.next_attempt_at)


class HubSpotClientTests(TestCase):
    """form_submission_exists pages newest-first and stops at the cutoff time."""

    def _resp(self, payload, status=200):
        class R:
            status_code = status
            text = ''

            def json(self):
                return payload

        return R()

    @override_settings(HUBSPOT_PANA_PRIVATE_APP_TOKEN='pat-test')
    def test_finds_matching_email_case_insensitively(self):
        page = {'results': [
            {'submittedAt': 2_000, 'values': [{'name': 'email', 'value': 'Other@x.com'}]},
            {'submittedAt': 1_500, 'values': [{'name': 'email', 'value': 'Ola@Gmail.com'}]},
        ]}
        with patch('requests.request', return_value=self._resp(page)) as req:
            self.assertTrue(hubspot.form_submission_exists('f', 'ola@gmail.com', since_ms=1_000))
        self.assertEqual(req.call_args.kwargs['headers']['Authorization'], 'Bearer pat-test')

    @override_settings(HUBSPOT_PANA_PRIVATE_APP_TOKEN='pat-test')
    def test_stops_at_older_submissions(self):
        page = {'results': [
            {'submittedAt': 500, 'values': [{'name': 'email', 'value': 'ola@gmail.com'}]},
        ], 'paging': {'next': {'after': 'x'}}}
        with patch('requests.request', return_value=self._resp(page)) as req:
            self.assertFalse(hubspot.form_submission_exists('f', 'ola@gmail.com', since_ms=1_000))
        req.assert_called_once()

    @override_settings(HUBSPOT_PANA_PORTAL_ID='244735924', HUBSPOT_PANA_PRIVATE_APP_TOKEN='pat-test')
    def test_submit_uses_secure_endpoint_with_email_only(self):
        with patch('requests.request', return_value=self._resp({}, 200)) as req:
            hubspot.submit_form(REMINDER_FORM, {'email': 'ola@gmail.com'}, page_uri='https://olai.pana.space/onboarding')
        method, url = req.call_args.args
        self.assertEqual(method, 'POST')
        self.assertEqual(
            url,
            'https://api.hsforms.com/submissions/v3/integration/secure/submit/244735924/' + REMINDER_FORM,
        )
        body = req.call_args.kwargs['json']
        self.assertEqual(body['fields'], [{'objectTypeId': '0-1', 'name': 'email', 'value': 'ola@gmail.com'}])
        self.assertEqual(body['context']['pageUri'], 'https://olai.pana.space/onboarding')

    @override_settings(HUBSPOT_PANA_PRIVATE_APP_TOKEN='pat-test')
    def test_status_codes_map_to_error_kinds(self):
        import requests

        for code, exc in ((400, hubspot.HubSpotRejected), (401, hubspot.HubSpotRetryable),
                          (429, hubspot.HubSpotRetryable), (502, hubspot.HubSpotAmbiguous)):
            with patch('requests.request', return_value=self._resp({}, code)):
                with self.assertRaises(exc):
                    hubspot.submit_form('f', {'email': 'a@b.com'})
        with patch('requests.request', side_effect=requests.exceptions.ReadTimeout()):
            with self.assertRaises(hubspot.HubSpotAmbiguous):
                hubspot.submit_form('f', {'email': 'a@b.com'})
        with patch('requests.request', side_effect=requests.exceptions.ConnectTimeout()):
            with self.assertRaises(hubspot.HubSpotRetryable):
                hubspot.submit_form('f', {'email': 'a@b.com'})


class ContactPropertySyncTests(LifecycleTestBase):
    def test_off_by_default_no_contact_writes(self):
        user, _ = self.make_olai_user()
        with patch(UPSERT) as upsert:
            self.run_reminder(user)
            tasks.sync_signal_to_hubspot(str(ProductSignal.objects.filter(user=user).first().pk))
        upsert.assert_not_called()

    @override_settings(HUBSPOT_OLAI_SYNC_CONTACT_PROPERTIES=True)
    def test_when_on_writes_only_olai_properties(self):
        user, ws = self.make_olai_user(card_done=True)
        record_billing_signals(ws, source='stripe')
        with patch(UPSERT) as upsert:
            tasks.sync_signal_to_hubspot(str(ProductSignal.objects.filter(user=user).first().pk))
            self.run_reminder(user)
        milestone_props = upsert.call_args_list[0].args[1]
        self.assertTrue(all(k.startswith('olai_') for k in milestone_props), milestone_props)
        self.assertIn('olai_signup_completed_at', milestone_props)
        resume_props = upsert.call_args_list[1].args[1]
        self.assertEqual(resume_props['olai_resume_step'], 'payment')
        self.assertIn('olai.pana.space/login?next=', resume_props['olai_resume_url'])


@override_settings(
    PUBLIC_SIGNUP_ENABLED=True,
    CACHES={'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache'}},
    **LIVE,
)
class SignupIntegrationTests(TestCase):
    url = '/api/v1/users/auth/signup/'

    def setUp(self):
        cache.clear()  # signup is rate limited per IP and email
        patcher = patch('apps.users.api.auth_signup.send_olai_individual_welcome')
        self.olai_welcome = patcher.start()
        self.addCleanup(patcher.stop)

    def signup(self, email, **extra):
        return APIClient().post(
            self.url,
            {'name': 'Ola Person', 'email': email, 'password': 'SecurePass123!', **extra},
            format='json',
        )

    @patch('apps.users.api.auth_signup.send_welcome_email')
    def test_personal_email_signup_records_signal(self, legacy_welcome):
        resp = self.signup('new1@gmail.com')
        self.assertEqual(resp.status_code, 201)
        user = User.objects.get(email='new1@gmail.com')
        self.assertTrue(
            ProductSignal.objects.filter(user=user, signal_type=ProductSignal.SIGNUP_COMPLETED).exists()
        )
        # New welcome flow is live → HubSpot sends it; neither direct welcome does.
        legacy_welcome.assert_not_called()
        self.olai_welcome.assert_not_called()

    @patch('apps.users.api.auth_signup.send_welcome_email')
    def test_work_email_signup_records_signal(self, _):
        resp = self.signup('sam@freshco-labs.com')
        self.assertEqual(resp.status_code, 201)
        user = User.objects.get(email='sam@freshco-labs.com')
        self.assertTrue(ProductSignal.objects.filter(user=user).exists())

    @patch('apps.users.api.auth_signup.send_welcome_email')
    def test_claimed_work_domain_access_request_records_nothing(self, _):
        owner = User.objects.create_user(email='boss@claimedco.com', password='x', name='Boss')
        Workspace.objects.create(name='Claimed', owner=owner, domain='claimedco.com')
        OnboardingSession.objects.create(user=owner, is_completed=True)

        resp = self.signup('worker@claimedco.com')
        self.assertEqual(resp.status_code, 409)
        self.assertFalse(User.objects.filter(email='worker@claimedco.com').exists())
        self.assertFalse(ProductSignal.objects.exists())

    @patch('apps.users.api.auth_signup.send_welcome_email')
    def test_signup_without_consent_field_gets_both_emails(self, _):
        # Signup form no longer sends marketing_email_consent.
        self.assertEqual(self.signup('new2@gmail.com').status_code, 201)
        user = User.objects.get(email='new2@gmail.com')
        ws = Workspace.objects.get(owner=user)

        # Stopped at onboarding → reminder 24h later.
        send, _ = queue_send(user, LifecycleEmailSend.INCOMPLETE_SIGNUP)
        with patch(GET_CONTACT, return_value=None), patch(SUBMIT_FORM) as submit:
            self.assertEqual(process_send(send.pk, now=later(25)), LifecycleEmailSend.SUBMITTED)
        self.assertEqual(submit.call_args.args, (REMINDER_FORM, {'email': 'new2@gmail.com'}))

        # Completes later → welcome too.
        ws.subscription_status = 'active'
        ws.save(update_fields=['subscription_status'])
        OnboardingSession.objects.filter(user=user).update(is_completed=True)
        record_signal(user, ProductSignal.FIRST_PRODUCT_ENTRY)
        with patch(GET_CONTACT, return_value=None), patch(SUBMIT_FORM) as submit:
            tasks.evaluate_welcome(str(user.pk))
        self.assertEqual(submit.call_args.args, (WELCOME_FORM, {'email': 'new2@gmail.com'}))

    @override_settings(OLAI_LIFECYCLE_EMAILS_ENABLED=False)
    @patch('apps.users.api.auth_signup.send_welcome_email')
    def test_olai_welcome_sent_until_new_flow_live(self, legacy_welcome):
        # Individual signup sends the Olai welcome, not the Events template.
        self.signup('new3@gmail.com')
        legacy_welcome.assert_not_called()
        self.olai_welcome.assert_called_once()

    @patch('apps.users.api.auth_signup.send_welcome_email')
    def test_events_signup_untouched(self, legacy_welcome):
        resp = self.signup('teamer@acme-co.com', plan='team', company_name='Acme Co')
        self.assertEqual(resp.status_code, 201)
        user = User.objects.get(email='teamer@acme-co.com')
        self.assertFalse(ProductSignal.objects.filter(user=user).exists())
        legacy_welcome.assert_called_once()
        self.olai_welcome.assert_not_called()

    @patch('apps.users.api.auth_signup.send_welcome_email')
    def test_existing_account_attempt_records_nothing(self, _):
        self.signup('dupe@gmail.com')
        user = User.objects.get(email='dupe@gmail.com')
        ProductSignal.objects.filter(user=user).delete()
        resp = self.signup('dupe@gmail.com')
        # 400 from the serializer, or 409 where signup checks existing accounts first.
        self.assertIn(resp.status_code, (400, 409))
        self.assertFalse(ProductSignal.objects.filter(user=user).exists())

    @patch('apps.users.api.auth_signup.send_welcome_email')
    def test_hubspot_or_broker_failure_does_not_block_signup(self, _):
        with patch.object(
            tasks.sync_signal_to_hubspot, 'delay', side_effect=RuntimeError('broker down')
        ), self.captureOnCommitCallbacks(execute=True):
            resp = self.signup('new4@gmail.com')
        self.assertEqual(resp.status_code, 201)
