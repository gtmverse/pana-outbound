"""
Staging verification for Olai lifecycle emails.

    python manage.py olai_lifecycle_report someone@example.com
    python manage.py olai_lifecycle_report someone@example.com --check-hubspot
    python manage.py olai_lifecycle_report someone@example.com --backdate-hours 25

Prints the user's eligibility, product signals and send rows. With
--check-hubspot it also asks HubSpot (read-only) whether each submitted or
unknown row has a matching form submission, using the same endpoint the
timeout reconciliation relies on, and shows the contact's unsubscribe flag.

--backdate-hours moves created_at back to simulate the 24h wait. It only runs
when OLAI_LIFECYCLE_ALLOW_BACKDATE=true (never set that in production).
"""

import datetime as dt

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone

from apps.olai_lifecycle.models import LifecycleEmailSend, ProductSignal


class Command(BaseCommand):
    help = 'Show Olai lifecycle email state for one user (staging verification).'

    def add_arguments(self, parser):
        parser.add_argument('email')
        parser.add_argument('--check-hubspot', action='store_true')
        parser.add_argument('--backdate-hours', type=float, default=None)

    def handle(self, *args, email, check_hubspot, backdate_hours, **options):
        from apps.olai_lifecycle.services.config import release_cutoff

        user = get_user_model().objects.filter(email__iexact=email.strip()).first()
        if user is None:
            raise CommandError(f'No user with email {email}')

        if backdate_hours is not None:
            self._backdate(user, backdate_hours, release_cutoff())

        self._eligibility(user)
        self._signals(user)
        self._sends(user, check_hubspot)

    def _backdate(self, user, hours, cutoff):
        if not getattr(settings, 'OLAI_LIFECYCLE_ALLOW_BACKDATE', False):
            raise CommandError('Backdating is disabled. Set OLAI_LIFECYCLE_ALLOW_BACKDATE=true on staging only.')
        new_created = timezone.now() - dt.timedelta(hours=hours)
        get_user_model().objects.filter(pk=user.pk).update(created_at=new_created)
        user.refresh_from_db()
        self.stdout.write(self.style.WARNING(f'created_at moved to {new_created.isoformat()}'))
        if cutoff is not None and new_created < cutoff:
            self.stdout.write(self.style.ERROR(
                f'created_at is now before OLAI_LIFECYCLE_CUTOFF ({cutoff.isoformat()}); '
                'the user is excluded. Set the cutoff earlier than created_at.'
            ))

    def _eligibility(self, user):
        from apps.olai_lifecycle.services.config import ready_to_send, release_cutoff
        from apps.olai_lifecycle.services.eligibility import (
            access_state,
            evaluate_reminder,
            evaluate_welcome,
            lifecycle_exclusion,
            olai_workspace_for,
            onboarding_completed,
            resume_step_for,
        )

        ws = olai_workspace_for(user)
        access = access_state(ws)
        self.stdout.write(self.style.MIGRATE_HEADING(f'User {user.email} ({user.pk})'))
        rows = [
            ('created_at', user.created_at.isoformat()),
            ('release cutoff', (release_cutoff() or 'NOT SET')),
            ('exclusion', lifecycle_exclusion(user) or 'none (in scope)'),
            ('workspace', f'{ws.pk} status={ws.subscription_status or "-"}' if ws else 'none'),
            ('access', f'paid={access.paid} trial={access.trial} free={access.free}'),
            ('onboarding completed', onboarding_completed(user)),
            ('resume step', resume_step_for(user) or 'none (activated)'),
            ('welcome decision', self._decision(evaluate_welcome(user))),
            ('reminder decision', self._decision(evaluate_reminder(user))),
            ('ready to send welcome/reminder', f'{ready_to_send("welcome")}/{ready_to_send("incomplete_signup")}'),
        ]
        for label, value in rows:
            self.stdout.write(f'  {label:<32} {value}')

    @staticmethod
    def _decision(decision):
        verdict = 'SEND' if decision.send else 'skip'
        return f'{verdict} ({decision.reason})'

    def _signals(self, user):
        self.stdout.write(self.style.MIGRATE_HEADING('Signals'))
        signals = ProductSignal.objects.filter(user=user).order_by('occurred_at')
        if not signals:
            self.stdout.write('  (none)')
        for sig in signals:
            synced = sig.hubspot_synced_at.isoformat() if sig.hubspot_synced_at else '-'
            self.stdout.write(
                f'  {sig.signal_type:<28} {sig.occurred_at.isoformat()}  source={sig.source or "-"}  '
                f'event_id={sig.pk}  hubspot_synced={synced}'
            )

    def _sends(self, user, check_hubspot):
        from apps.olai_lifecycle.services import hubspot_client as hubspot
        from apps.olai_lifecycle.services.config import HUBSPOT_OPTOUT_PROPERTY, form_id_for
        from apps.olai_lifecycle.services.dispatch import CLOCK_SKEW

        self.stdout.write(self.style.MIGRATE_HEADING('Send rows'))
        sends = LifecycleEmailSend.objects.filter(user=user).order_by('created_at')
        if not sends:
            self.stdout.write('  (none)')
        for send in sends:
            self.stdout.write(
                f'  {send.email_type:<18} status={send.status:<11} reason={send.reason or "-"}  '
                f'attempts={send.attempts}  dispatched={send.dispatched_at.isoformat() if send.dispatched_at else "-"}  '
                f'submitted={send.submitted_at.isoformat() if send.submitted_at else "-"}'
            )
            if send.resume_url:
                self.stdout.write(f'    resume: {send.resume_step} {send.resume_url}')
            if send.last_error:
                self.stdout.write(self.style.WARNING(f'    last_error: {send.last_error[:300]}'))
            if check_hubspot and send.dispatched_at:
                try:
                    found = hubspot.form_submission_exists(
                        form_id_for(send.email_type),
                        user.email,
                        since_ms=int((send.dispatched_at - CLOCK_SKEW).timestamp() * 1000),
                    )
                    self.stdout.write(f'    HubSpot form submission since dispatch: {"FOUND" if found else "not found"}')
                except hubspot.HubSpotError as exc:
                    self.stdout.write(self.style.ERROR(f'    HubSpot submissions lookup failed: {exc}'))

        if check_hubspot:
            try:
                contact = hubspot.get_contact(user.email, [HUBSPOT_OPTOUT_PROPERTY])
                state = 'no contact yet' if contact is None else f'{HUBSPOT_OPTOUT_PROPERTY}={contact.get(HUBSPOT_OPTOUT_PROPERTY)}'
                self.stdout.write(f'  HubSpot contact: {state}')
            except hubspot.HubSpotError as exc:
                self.stdout.write(self.style.ERROR(f'  HubSpot contact lookup failed: {exc}'))
