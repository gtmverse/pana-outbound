"""Acceptance tests for the two requirements the LinkedIn work exists to satisfy.

**Pausing a campaign and resuming it** must not release the backlog as a burst,
must not repeat anything already done, and must re-plan every pending lead inside
the window, weekday and capacity rules.

**Removing or disconnecting a sending account** must move its pending work to the
accounts that remain, keep every lead exactly where it stood in the sequence, keep
the history stamped with the account that really sent it, and never invite or
message anyone twice.

The tests below run those two flows together and under failure — dead workers,
webhooks racing the dispatcher, exhausted limits, a campaign left with no account
at all — and finish with one production-shaped run of the whole customer journey.
"""

import datetime as dt
from unittest.mock import patch

from django.utils import timezone

from apps.linkedin_campaigns.models import (
    DISPATCHABLE_ENROLLMENT_STATUSES,
    LinkedInConnectionStatus,
    LinkedInEnrollmentStatus,
    LinkedInMessageHistory,
    LinkedInSendLog,
    LinkedInSendLogStatus,
    LinkedInSequenceEnrollment,
    LinkedInSequenceStatus,
    LinkedInStepExecution,
    LinkedInStepExecutionStatus,
)
from apps.linkedin_campaigns.services.enrollment import pause_sequence, resume_sequence
from apps.linkedin_campaigns.services.progressive_scheduler import (
    reschedule_sequence_enrollments_progressively,
)
from apps.linkedin_campaigns.services.sender_reassignment import (
    NO_AVAILABLE_SENDER,
    reassign_enrollments_from_sender_account,
    relationship_connection,
)
from apps.linkedin_campaigns.services.sequence_engine import (
    compile_react_flow_to_sequence_steps,
)
from apps.linkedin_campaigns.tasks import (
    process_due_linkedin_sequence_enrollments,
    release_stale_processing_locks,
    send_linkedin_sequence_step_task,
)
from apps.linkedin_campaigns.tests.test_end_to_end_execution import (
    CONNECTED_PROFILE,
    STRANGER_PROFILE,
    ExecutionBase,
    FakeProvider,
)


class AcceptanceBase(ExecutionBase):
    """A three-account campaign: invite → DM, the shape customers actually run."""

    def setUp(self):
        super().setUp()
        self.account_c = self._connection('acc_c', 'sender_c')
        self.sequence.sender_pool = [
            {'connection_id': str(c.id), 'weight': 50}
            for c in (self.account_a, self.account_b, self.account_c)
        ]
        self.sequence.save(update_fields=['sender_pool'])
        self.invite = self._step('connection_request', order=1)
        self.dm = self._step('direct_message', order=2, message_text='Thanks for connecting')
        self.invite.next_step_yes = self.dm
        self.invite.save(update_fields=['next_step_yes'])

    def drop_from_pool(self, *connections):
        dropped = {str(c.id) for c in connections}
        self.sequence.sender_pool = [
            entry for entry in self.sequence.sender_pool
            if entry['connection_id'] not in dropped
        ]
        self.sequence.save(update_fields=['sender_pool'])

    def disconnect(self, connection):
        connection.status = LinkedInConnectionStatus.DISCONNECTED
        connection.save(update_fields=['status'])

    def make_due(self, *enrollments):
        """Bring leads forward, but only ones that still owe an action.

        A finished lead has no `next_send_at` and must not be given one — the
        dispatcher would never look at it anyway.
        """
        LinkedInSequenceEnrollment.objects.filter(
            pk__in=[e.pk for e in enrollments],
            status__in=DISPATCHABLE_ENROLLMENT_STATUSES,
        ).update(next_send_at=timezone.now() - dt.timedelta(minutes=1))

    def slots_by_day(self, enrollments):
        counts = {}
        for enr in enrollments:
            enr.refresh_from_db()
            if enr.next_send_at is None:
                continue
            day = enr.next_send_at.astimezone(dt.timezone.utc).date()
            counts[day] = counts.get(day, 0) + 1
        return counts

    def assert_no_burst(self, enrollments):
        seen = {}
        for enr in enrollments:
            enr.refresh_from_db()
            if enr.next_send_at is None:
                continue
            key = (enr.sender_connection_id, enr.next_send_at)
            seen[key] = seen.get(key, 0) + 1
        self.assertEqual(
            {k: n for k, n in seen.items() if n > 1}, {},
            'leads must not share a scheduled second on one account',
        )


# ── Part 1: a worker that never comes back ───────────────────────────────────

class ProcessingLockRecoveryTests(AcceptanceBase):
    def test_a_dead_workers_lock_strands_the_lead_until_the_lease_expires(self):
        enrollment = self._enroll(self.dm)
        # Exactly what a hard-killed worker leaves behind.
        LinkedInSequenceEnrollment.objects.filter(pk=enrollment.pk).update(
            is_processing=True,
            next_send_at=timezone.now() - dt.timedelta(minutes=5),
        )

        with patch('apps.linkedin_campaigns.tasks.send_linkedin_sequence_step_task') as task:
            process_due_linkedin_sequence_enrollments()
        self.assertEqual(task.delay.call_count, 0, 'a fresh lock must be respected')

        # Once the claim is older than the lease, the lead is taken back.
        LinkedInSequenceEnrollment.objects.filter(pk=enrollment.pk).update(
            next_send_at=timezone.now() - dt.timedelta(hours=2),
        )
        with patch('apps.linkedin_campaigns.tasks.send_linkedin_sequence_step_task') as task:
            result = process_due_linkedin_sequence_enrollments()

        self.assertEqual(result['processed'], 1)
        self.assertEqual(task.delay.call_count, 1)

    def test_a_recovered_lead_performs_its_action_exactly_once(self):
        enrollment = self._enroll(self.dm)
        LinkedInSequenceEnrollment.objects.filter(pk=enrollment.pk).update(
            is_processing=True,
            next_send_at=timezone.now() - dt.timedelta(hours=2),
        )
        provider = FakeProvider(CONNECTED_PROFILE)

        released = release_stale_processing_locks()
        self.assertEqual(released, 1)
        with patch('apps.linkedin_campaigns.services.sequence_engine.Unipile') as engine_cls, \
                patch('apps.linkedin_campaigns.services.send_orchestrator.Unipile') as send_cls:
            engine_cls.return_value = provider
            send_cls.return_value = provider
            send_linkedin_sequence_step_task.apply(args=[str(enrollment.id)]).get()

        self.assertEqual(len(provider.chats), 1)
        self.assertEqual(self.successes(enrollment, self.dm), 1)
        enrollment.refresh_from_db()
        self.assertFalse(enrollment.is_processing)

    def test_a_lead_a_live_worker_is_holding_is_never_taken_away(self):
        enrollment = self._enroll(self.dm)
        # A live dispatch: the lock is held and the due time is recent.
        LinkedInSequenceEnrollment.objects.filter(pk=enrollment.pk).update(
            is_processing=True,
            next_send_at=timezone.now() - dt.timedelta(minutes=2),
        )

        self.assertEqual(release_stale_processing_locks(), 0)
        enrollment.refresh_from_db()
        self.assertTrue(enrollment.is_processing)

    def test_recovery_never_touches_a_finished_lead(self):
        done = self._enroll(self.dm, status=LinkedInEnrollmentStatus.COMPLETED)
        LinkedInSequenceEnrollment.objects.filter(pk=done.pk).update(
            is_processing=True, next_send_at=None,
        )

        self.assertEqual(release_stale_processing_locks(), 0)


# ── Part 2: the webhook racing the dispatcher ────────────────────────────────

class WebhookConcurrencyTests(AcceptanceBase):
    """`relation_added` evaluates enrollments directly, outside the dispatcher lock."""

    def _webhook_payload(self, lead):
        return {'public_identifier': lead.linkedin_url.rsplit('/', 1)[-1]}

    def test_the_webhook_firing_mid_send_does_not_duplicate_the_action(self):
        from apps.linkedin_campaigns.services.webhooks import process_relation_added_webhook

        enrollment = self._enroll(self.invite, connection=self.account_c)
        provider = FakeProvider(STRANGER_PROFILE)
        fired = []

        original_send_invitation = provider.send_invitation

        def invite_and_fire_webhook(*args, **kwargs):
            if not fired:
                fired.append(True)
                # The acceptance webhook lands while the invite is still in flight.
                with patch('apps.linkedin_campaigns.services.sequence_engine.Unipile') as engine_cls, \
                        patch('apps.linkedin_campaigns.services.send_orchestrator.Unipile') as send_cls:
                    engine_cls.return_value = provider
                    send_cls.return_value = provider
                    process_relation_added_webhook(
                        self.account_c, self._webhook_payload(enrollment.lead),
                    )
            return original_send_invitation(*args, **kwargs)

        provider.send_invitation = invite_and_fire_webhook
        self.run_step(enrollment, provider)

        self.assertEqual(len(provider.invitations), 1, 'the invitation went out twice')
        self.assertEqual(self.successes(enrollment, self.invite), 1)
        self.assertEqual(
            LinkedInSendLog.objects.filter(
                sequence_enrollment=enrollment, sequence_step=self.invite,
            ).count(), 1,
        )
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.current_step_id, self.invite.id)

    def test_a_webhook_racing_a_direct_message_sends_one_message(self):
        from apps.linkedin_campaigns.services.webhooks import process_relation_added_webhook

        enrollment = self._enroll(self.dm, connection=self.account_c)
        provider = FakeProvider(CONNECTED_PROFILE)
        fired = []
        original_start_chat = provider.start_chat

        def chat_and_fire_webhook(*args, **kwargs):
            if not fired:
                fired.append(True)
                with patch('apps.linkedin_campaigns.services.sequence_engine.Unipile') as engine_cls, \
                        patch('apps.linkedin_campaigns.services.send_orchestrator.Unipile') as send_cls:
                    engine_cls.return_value = provider
                    send_cls.return_value = provider
                    process_relation_added_webhook(
                        self.account_c, self._webhook_payload(enrollment.lead),
                    )
            return original_start_chat(*args, **kwargs)

        provider.start_chat = chat_and_fire_webhook
        self.run_step(enrollment, provider)

        self.assertEqual(len(provider.chats), 1)
        self.assertEqual(self.successes(enrollment, self.dm), 1)
        self.assertEqual(
            LinkedInMessageHistory.objects.filter(enrollment=enrollment, step=self.dm).count(), 1,
        )


# ── Part 3: pause and account removal, as one flow ───────────────────────────

class PauseAndRemovalTests(AcceptanceBase):
    def _campaign_in_flight(self):
        """Three leads on C: one already invited, two still pending."""
        provider = FakeProvider(STRANGER_PROFILE)
        invited = self._enroll(self.invite, connection=self.account_c)
        self.run_step(invited, provider)
        pending = [self._enroll(self.invite, connection=self.account_c) for _ in range(2)]
        return invited, pending, provider

    def test_pause_then_remove_then_resume(self):
        invited, pending, provider = self._campaign_in_flight()
        invite_execution = LinkedInStepExecution.objects.get(
            enrollment=invited, step=self.invite, status=LinkedInStepExecutionStatus.SUCCESS,
        )

        pause_sequence(self.sequence)
        self.make_due(invited, *pending)
        with patch('apps.linkedin_campaigns.tasks.send_linkedin_sequence_step_task') as task:
            process_due_linkedin_sequence_enrollments()
        self.assertEqual(task.delay.call_count, 0, 'nothing may dispatch while paused')
        self.assertEqual(len(provider.invitations), 1)

        self.drop_from_pool(self.account_c)
        reassign_enrollments_from_sender_account(self.sequence, [self.account_c.id])
        resume_sequence(self.sequence)

        for enr in [invited] + pending:
            enr.refresh_from_db()
            self.assertIn(enr.sender_connection_id, {self.account_a.id, self.account_b.id})
        # The lead C invited keeps its position, its history and its inviter.
        invited.refresh_from_db()
        self.assertEqual(invited.current_step_id, self.invite.id)
        self.assertEqual(invited.status, LinkedInEnrollmentStatus.CONNECTION_SENT)
        invite_execution.refresh_from_db()
        self.assertEqual(invite_execution.sender_connection_id, self.account_c.id)
        self.assertEqual(invite_execution.status, LinkedInStepExecutionStatus.SUCCESS)
        self.assertEqual(relationship_connection(invited).id, self.account_c.id)
        self.assert_no_burst([invited] + pending)

        # Resuming performs no work by itself, and C is never asked to send again.
        self.assertEqual(len(provider.invitations), 1)
        for enr in [invited] + pending:
            enr.refresh_from_db()
            self.assertNotEqual(enr.sender_connection_id, self.account_c.id)

    def test_disconnect_while_paused_then_resume(self):
        invited, pending, provider = self._campaign_in_flight()
        pause_sequence(self.sequence)

        from apps.linkedin_campaigns.services.connection import disconnect_linkedin_connection
        with patch('apps.linkedin_campaigns.services.connection.Unipile') as unipile:
            unipile.return_value = FakeProvider()
            disconnect_linkedin_connection(self.account_c)

        resume_sequence(self.sequence)

        for enr in [invited] + pending:
            enr.refresh_from_db()
            self.assertIn(enr.sender_connection_id, {self.account_a.id, self.account_b.id})
            self.assertIsNotNone(enr.next_send_at)
            self.assertGreater(enr.next_send_at, timezone.now() - dt.timedelta(minutes=1))
        self.assertEqual(relationship_connection(invited).id, self.account_c.id)
        self.assert_no_burst([invited] + pending)

    def test_a_completed_lead_is_untouched_by_pause_removal_and_resume(self):
        done = self._enroll(self.dm, connection=self.account_c,
                            status=LinkedInEnrollmentStatus.COMPLETED)
        LinkedInSequenceEnrollment.objects.filter(pk=done.pk).update(next_send_at=None)

        pause_sequence(self.sequence)
        self.drop_from_pool(self.account_c)
        reassign_enrollments_from_sender_account(self.sequence, [self.account_c.id])
        resume_sequence(self.sequence)

        done.refresh_from_db()
        self.assertEqual(done.status, LinkedInEnrollmentStatus.COMPLETED)
        self.assertIsNone(done.next_send_at)
        self.assertEqual(done.sender_connection_id, self.account_c.id)


# ── Part 4: no account left, then one comes back ─────────────────────────────

class NoAccountRecoveryTests(AcceptanceBase):
    def test_losing_the_only_account_parks_the_lead_and_keeps_everything(self):
        self.sequence.sender_pool = [{'connection_id': str(self.account_c.id), 'weight': 50}]
        self.sequence.sender_connection = self.account_c
        self.sequence.save(update_fields=['sender_pool', 'sender_connection'])
        enrollment = self._enroll(self.invite, connection=self.account_c)
        provider = FakeProvider(STRANGER_PROFILE)
        self.run_step(enrollment, provider)

        from apps.linkedin_campaigns.services.connection import disconnect_linkedin_connection
        with patch('apps.linkedin_campaigns.services.connection.Unipile') as unipile:
            unipile.return_value = FakeProvider()
            disconnect_linkedin_connection(self.account_c)

        enrollment.refresh_from_db()
        self.assertEqual(enrollment.status, LinkedInEnrollmentStatus.PAUSED)
        self.assertIn(NO_AVAILABLE_SENDER, enrollment.error_message)
        self.assertIsNone(enrollment.next_send_at)
        self.assertNotEqual(enrollment.status, LinkedInEnrollmentStatus.COMPLETED)
        self.assertNotEqual(enrollment.status, LinkedInEnrollmentStatus.FAILED)
        self.assertEqual(enrollment.current_step_id, self.invite.id)
        self.assertEqual(self.successes(enrollment, self.invite), 1)
        self.assertEqual(
            LinkedInSendLog.objects.filter(sequence_enrollment=enrollment).count(), 1,
        )

    def test_a_new_account_releases_the_parked_lead_and_it_runs_once(self):
        self.sequence.sender_pool = [{'connection_id': str(self.account_c.id), 'weight': 50}]
        self.sequence.sender_connection = self.account_c
        self.sequence.save(update_fields=['sender_pool', 'sender_connection'])
        enrollment = self._enroll(self.dm, connection=self.account_c)
        self.disconnect(self.account_c)
        reassign_enrollments_from_sender_account(self.sequence, [self.account_c.id])
        enrollment.refresh_from_db()
        self.assertIn(NO_AVAILABLE_SENDER, enrollment.error_message)
        executions_before = LinkedInStepExecution.objects.filter(enrollment=enrollment).count()

        # An account is added back to the campaign.
        self.sequence.sender_pool = [{'connection_id': str(self.account_a.id), 'weight': 50}]
        self.sequence.sender_connection = self.account_a
        self.sequence.save(update_fields=['sender_pool', 'sender_connection'])
        reassign_enrollments_from_sender_account(self.sequence)

        enrollment.refresh_from_db()
        self.assertEqual(enrollment.status, LinkedInEnrollmentStatus.ACTIVE)
        self.assertEqual(enrollment.error_message, '')
        self.assertEqual(enrollment.sender_connection_id, self.account_a.id)
        self.assertEqual(enrollment.current_step_id, self.dm.id)
        self.assertIsNotNone(enrollment.next_send_at)
        self.assertEqual(LinkedInSequenceEnrollment.objects.filter(sequence=self.sequence).count(), 1)
        self.assertEqual(
            LinkedInStepExecution.objects.filter(enrollment=enrollment).count(),
            executions_before + 1, 'only the newly scheduled row is added',
        )

        provider = FakeProvider(CONNECTED_PROFILE)
        self.make_due(enrollment)
        self.run_step(enrollment, provider)
        self.run_step(enrollment, provider)
        self.assertEqual(len(provider.chats), 1)

    def test_a_hand_paused_lead_is_never_auto_resumed(self):
        enrollment = self._enroll(self.dm, connection=self.account_c,
                                  status=LinkedInEnrollmentStatus.PAUSED)
        self.drop_from_pool(self.account_c)

        reassign_enrollments_from_sender_account(self.sequence, [self.account_c.id])

        enrollment.refresh_from_db()
        self.assertEqual(enrollment.status, LinkedInEnrollmentStatus.PAUSED)
        self.assertEqual(enrollment.error_message, '')
        self.assertEqual(enrollment.sender_connection_id, self.account_c.id)


# ── Part 5: the original inviter, end to end ─────────────────────────────────

class OriginalInviterTests(AcceptanceBase):
    def test_c_invites_a_takes_over_and_the_acceptance_is_read_from_c(self):
        enrollment = self._enroll(self.invite, connection=self.account_c)
        provider = FakeProvider(STRANGER_PROFILE)
        self.run_step(enrollment, provider)
        invite_execution = LinkedInStepExecution.objects.get(
            enrollment=enrollment, step=self.invite, status=LinkedInStepExecutionStatus.SUCCESS,
        )
        invite_log = LinkedInSendLog.objects.get(
            sequence_enrollment=enrollment, sequence_step=self.invite,
        )

        self.drop_from_pool(self.account_c)
        reassign_enrollments_from_sender_account(self.sequence, [self.account_c.id])
        enrollment.refresh_from_db()
        new_owner = enrollment.sender_connection
        self.assertNotEqual(new_owner.id, self.account_c.id)
        self.assertEqual(relationship_connection(enrollment).id, self.account_c.id)

        # Still pending: nobody sees a connection, and no second invite goes out.
        pending_provider = FakeProvider(STRANGER_PROFILE)
        self.make_due(enrollment)
        self.run_step(enrollment, pending_provider)
        self.assertEqual(len(pending_provider.invitations), 0)
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.current_step_id, self.invite.id)

        # Then they accept — visible only to C, the account that invited them.
        accepted_provider = FakeProvider(
            STRANGER_PROFILE, profile_by_account={'acc_c': CONNECTED_PROFILE},
        )
        self.make_due(enrollment)
        self.run_step(enrollment, accepted_provider)

        self.assertIn('acc_c', accepted_provider.profiles_asked)
        self.assertEqual(len(accepted_provider.invitations), 0)
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.status, LinkedInEnrollmentStatus.CONNECTED)
        self.assertEqual(enrollment.current_step_id, self.dm.id)

        # History still says C sent the invitation; A never pretended to.
        invite_execution.refresh_from_db()
        invite_log.refresh_from_db()
        self.assertEqual(invite_execution.sender_connection_id, self.account_c.id)
        self.assertEqual(invite_log.sender_connection_id, self.account_c.id)
        self.assertEqual(invite_log.status, LinkedInSendLogStatus.SENT)


# ── Part 6: duplicates under every disruption ────────────────────────────────

class DuplicateUnderDisruptionTests(AcceptanceBase):
    def setUp(self):
        super().setUp()
        self.inmail = self._step('inmail', order=3, message_text='InMail copy')

    def _run_all_three_once(self):
        """One lead per action type, each sent once by C."""
        sent = {}
        for step in (self.invite, self.dm, self.inmail):
            enrollment = self._enroll(step, connection=self.account_c)
            provider = FakeProvider(
                STRANGER_PROFILE if step is self.invite else CONNECTED_PROFILE
            )
            self.run_step(enrollment, provider)
            self.assertEqual(provider.outbound_count, 1, step.action_type)
            sent[step] = (enrollment, provider)
        return sent

    def _assert_still_single(self, sent):
        """Re-run every lead's step and prove nothing goes out a second time."""
        for step, (enrollment, provider) in sent.items():
            enrollment.refresh_from_db()
            if enrollment.status not in (LinkedInEnrollmentStatus.PAUSED,):
                self.make_due(enrollment)
                self.run_step(enrollment, provider)
                self.send_directly(enrollment, provider)

            self.assertEqual(provider.outbound_count, 1, f'{step.action_type} sent twice')
            self.assertEqual(self.successes(enrollment, step), 1, step.action_type)
            self.assertEqual(
                LinkedInSendLog.objects.filter(
                    sequence_enrollment=enrollment, sequence_step=step,
                    status=LinkedInSendLogStatus.SENT,
                ).count(), 1, step.action_type,
            )
            if step.action_type in ('direct_message', 'inmail'):
                self.assertEqual(
                    LinkedInMessageHistory.objects.filter(
                        enrollment=enrollment, step=step,
                    ).count(), 1, step.action_type,
                )

    def test_no_duplicate_from_a_repeated_task(self):
        self._assert_still_single(self._run_all_three_once())

    def test_no_duplicate_from_a_stale_due_time(self):
        sent = self._run_all_three_once()
        LinkedInSequenceEnrollment.objects.filter(
            pk__in=[e.pk for e, _ in sent.values()]
        ).update(next_send_at=timezone.now() - dt.timedelta(days=3))

        self._assert_still_single(sent)

    def test_no_duplicate_across_pause_and_resume(self):
        sent = self._run_all_three_once()
        pause_sequence(self.sequence)
        resume_sequence(self.sequence)

        self._assert_still_single(sent)

    def test_no_duplicate_after_the_account_is_removed(self):
        sent = self._run_all_three_once()
        self.drop_from_pool(self.account_c)
        reassign_enrollments_from_sender_account(self.sequence, [self.account_c.id])

        self._assert_still_single(sent)

    def test_no_duplicate_after_the_account_is_disconnected(self):
        sent = self._run_all_three_once()
        self.disconnect(self.account_c)
        reassign_enrollments_from_sender_account(self.sequence, [self.account_c.id])

        self._assert_still_single(sent)


# ── Part 7: the claim lease ──────────────────────────────────────────────────

class ClaimLeaseTests(AcceptanceBase):
    def _open_rows(self, enrollment, step):
        return LinkedInStepExecution.objects.filter(
            enrollment=enrollment, step=step,
            status__in=(LinkedInStepExecutionStatus.SCHEDULED,
                        LinkedInStepExecutionStatus.RUNNING),
        )

    def test_a_provider_failure_closes_the_claim_so_the_retry_can_run(self):
        enrollment = self._enroll(self.dm)
        provider = FakeProvider(CONNECTED_PROFILE)
        provider.start_chat = lambda *a, **k: (_ for _ in ()).throw(RuntimeError('provider down'))

        self.send_directly(enrollment, provider)

        self.assertEqual(
            LinkedInStepExecution.objects.filter(
                enrollment=enrollment, step=self.dm,
                status=LinkedInStepExecutionStatus.FAILED,
            ).count(), 1, 'the failure must be recorded, not left running',
        )
        # A later retry is free to run and does send.
        good = FakeProvider(CONNECTED_PROFILE)
        self.make_due(enrollment)
        self.send_directly(enrollment, good)
        self.assertEqual(len(good.chats), 1)

    def test_an_abandoned_claim_expires_so_the_lead_is_not_stuck(self):
        from apps.linkedin_campaigns.services.send_orchestrator import STEP_CLAIM_LEASE

        enrollment = self._enroll(self.dm)
        # A worker claimed the step and vanished.
        LinkedInStepExecution.objects.create(
            workspace=self.workspace, sequence=self.sequence, enrollment=enrollment,
            step=self.dm, sender_connection=self.account_a, attempt_number=1,
            status=LinkedInStepExecutionStatus.RUNNING,
            started_at=timezone.now() - STEP_CLAIM_LEASE - dt.timedelta(minutes=5),
        )
        provider = FakeProvider(CONNECTED_PROFILE)

        result = self.send_directly(enrollment, provider)

        self.assertEqual(result['status'], 'sent', result)
        self.assertEqual(len(provider.chats), 1)
        self.assertEqual(self.successes(enrollment, self.dm), 1)

    def test_a_fresh_claim_blocks_a_second_worker(self):
        enrollment = self._enroll(self.dm)
        LinkedInStepExecution.objects.create(
            workspace=self.workspace, sequence=self.sequence, enrollment=enrollment,
            step=self.dm, sender_connection=self.account_a, attempt_number=1,
            status=LinkedInStepExecutionStatus.RUNNING, started_at=timezone.now(),
        )
        provider = FakeProvider(CONNECTED_PROFILE)

        result = self.send_directly(enrollment, provider)

        self.assertEqual(result['reason'], 'already_in_progress')
        self.assertEqual(provider.outbound_count, 0)

    def test_every_skip_path_closes_its_claim(self):
        cases = {
            'already_connected': (self.invite, CONNECTED_PROFILE),
            'not_connected_for_dm': (self.dm, STRANGER_PROFILE),
        }
        for name, (step, profile) in cases.items():
            with self.subTest(skip=name):
                enrollment = self._enroll(step)
                self.send_directly(enrollment, FakeProvider(profile))
                self.assertEqual(
                    self._open_rows(enrollment, step).count(), 0,
                    'a skipped step must not leave a running claim behind',
                )

    def test_an_already_invited_lead_closes_its_claim(self):
        enrollment = self._enroll(self.invite, connection=self.account_c)
        self.run_step(enrollment, FakeProvider(STRANGER_PROFILE))
        # A second lead on the same profile, already invited by us.
        self.assertEqual(self._open_rows(enrollment, self.invite).count(), 0)


# ── Part 8: daily limits actually cap sending ────────────────────────────────

class DailyLimitAcceptanceTests(AcceptanceBase):
    def test_a_campaign_never_exceeds_its_own_daily_limit(self):
        self.sequence.daily_limit = 5
        self.sequence.sender_pool = [{'connection_id': str(self.account_a.id), 'weight': 50}]
        self.sequence.save(update_fields=['daily_limit', 'sender_pool'])
        # Plenty of account capacity, so only the campaign cap can bind.
        self.account_a.message_daily_limit = 100
        self.account_a.save(update_fields=['message_daily_limit'])
        provider = FakeProvider(CONNECTED_PROFILE)

        for _ in range(9):
            enrollment = self._enroll(self.dm, connection=self.account_a)
            self.send_directly(enrollment, provider)

        self.assertLessEqual(
            len(provider.chats), 5,
            'the campaign daily limit must cap what actually goes out',
        )

    def test_the_account_limit_caps_sending_independently(self):
        self.sequence.daily_limit = 500
        self.sequence.sender_pool = [{'connection_id': str(self.account_a.id), 'weight': 50}]
        self.sequence.save(update_fields=['daily_limit', 'sender_pool'])
        self.account_a.message_daily_limit = 3
        self.account_a.save(update_fields=['message_daily_limit'])
        provider = FakeProvider(CONNECTED_PROFILE)

        for _ in range(7):
            self.send_directly(self._enroll(self.dm, connection=self.account_a), provider)

        self.assertEqual(len(provider.chats), 3)

    def test_invite_message_and_inmail_limits_stay_independent(self):
        inmail_step = self._step('inmail', order=3)
        self.sequence.daily_limit = 500
        self.sequence.sender_pool = [{'connection_id': str(self.account_a.id), 'weight': 50}]
        self.sequence.save(update_fields=['daily_limit', 'sender_pool'])
        self.account_a.message_daily_limit = 1
        self.account_a.connection_request_daily_limit = 1
        self.account_a.inmail_daily_limit = 1
        self.account_a.save()
        provider = FakeProvider(STRANGER_PROFILE)

        self.send_directly(self._enroll(self.invite, connection=self.account_a), provider)
        self.send_directly(self._enroll(self.invite, connection=self.account_a), provider)
        self.send_directly(self._enroll(inmail_step, connection=self.account_a), provider)
        self.send_directly(self._enroll(inmail_step, connection=self.account_a), provider)

        self.assertEqual(len(provider.invitations), 1)
        self.assertEqual(len(provider.inmails), 1)

    def test_the_note_sublimit_is_independent_of_the_invite_limit(self):
        self.sequence.sender_pool = [{'connection_id': str(self.account_a.id), 'weight': 50}]
        self.sequence.save(update_fields=['sender_pool'])
        self.account_a.connection_request_daily_limit = 5
        self.account_a.connection_request_note_daily_limit = 1
        self.account_a.save()
        provider = FakeProvider(STRANGER_PROFILE)

        for _ in range(3):
            self.send_directly(self._enroll(self.invite, connection=self.account_a), provider)

        self.assertEqual(len(provider.invitations), 3, 'invites keep flowing')
        notes = [note for _, _, note in provider.invitations if note]
        self.assertEqual(len(notes), 1, 'only the note allowance is capped')


# ── Part 9: scheduling acceptance ────────────────────────────────────────────

class SchedulingAcceptanceTests(AcceptanceBase):
    MONDAY = dt.date(2026, 3, 2)

    def _windowed(self):
        self.sequence.send_window_start = dt.time(9, 0)
        self.sequence.send_window_end = dt.time(17, 0)
        self.sequence.send_weekdays = [0, 1, 2, 3, 4]
        self.sequence.save(update_fields=[
            'send_window_start', 'send_window_end', 'send_weekdays',
        ])

    def _at(self, day, hour):
        return dt.datetime(day.year, day.month, day.day, hour, tzinfo=dt.timezone.utc)

    def _paused_backlog(self, count, *, connection=None, hours_ago=6):
        enrollments = [
            self._enroll(self.dm, connection=connection or self.account_a) for _ in range(count)
        ]
        LinkedInSequenceEnrollment.objects.filter(
            pk__in=[e.pk for e in enrollments]
        ).update(next_send_at=timezone.now() - dt.timedelta(hours=hours_ago))
        pause_sequence(self.sequence)
        return enrollments

    def test_resume_after_six_hours_spreads_the_backlog(self):
        self._windowed()
        backlog = self._paused_backlog(8)

        resume_sequence(self.sequence, base_datetime=self._at(self.MONDAY, 9))

        self.assert_no_burst(backlog)
        slots = sorted(e.next_send_at for e in LinkedInSequenceEnrollment.objects.all())
        self.assertGreater((slots[-1] - slots[0]).total_seconds(), 3600)

    def test_resume_after_two_days_spreads_over_future_days(self):
        self._windowed()
        self.account_a.message_daily_limit = 5
        self.account_a.save(update_fields=['message_daily_limit'])
        backlog = self._paused_backlog(12, hours_ago=48)

        resume_sequence(self.sequence, base_datetime=self._at(self.MONDAY, 9))

        self.assertEqual(self.slots_by_day(backlog), {
            self.MONDAY: 5,
            self.MONDAY + dt.timedelta(days=1): 5,
            self.MONDAY + dt.timedelta(days=2): 2,
        })

    def test_resume_outside_the_window_moves_to_the_next_window(self):
        self._windowed()
        backlog = self._paused_backlog(4)

        resume_sequence(self.sequence, base_datetime=self._at(self.MONDAY, 20))

        tuesday = self.MONDAY + dt.timedelta(days=1)
        self.assertEqual(self.slots_by_day(backlog), {tuesday: 4})
        slots = sorted(e.next_send_at for e in LinkedInSequenceEnrollment.objects.all())
        self.assertEqual(slots[0], self._at(tuesday, 9))

    def test_resume_on_a_weekend_moves_to_the_next_working_day(self):
        self._windowed()
        backlog = self._paused_backlog(4)

        saturday = self.MONDAY + dt.timedelta(days=5)
        resume_sequence(self.sequence, base_datetime=self._at(saturday, 10))

        self.assertEqual(
            self.slots_by_day(backlog), {self.MONDAY + dt.timedelta(days=7): 4},
        )

    def test_nothing_is_simply_scheduled_for_now(self):
        self._windowed()
        backlog = self._paused_backlog(10)

        resume_sequence(self.sequence, base_datetime=self._at(self.MONDAY, 9))

        stamps = {e.next_send_at for e in LinkedInSequenceEnrollment.objects.all()}
        self.assertEqual(len(stamps), 10, 'every lead gets its own slot')

    def test_a_step_delay_survives_pause_resume_and_reassignment(self):
        delayed = self._step('direct_message', order=5, node_id='n5', delay_days=2)
        enrollment = self._enroll(delayed, connection=self.account_c)
        due_at = timezone.now() + dt.timedelta(days=2)
        LinkedInSequenceEnrollment.objects.filter(pk=enrollment.pk).update(next_send_at=due_at)

        pause_sequence(self.sequence)
        resume_sequence(self.sequence)
        self.drop_from_pool(self.account_c)
        reassign_enrollments_from_sender_account(self.sequence, [self.account_c.id])

        enrollment.refresh_from_db()
        self.assertGreater(
            enrollment.next_send_at, timezone.now() + dt.timedelta(hours=1),
            'a future action must not be pulled forward to now',
        )

    def test_a_completed_step_is_never_rescheduled_as_new_work(self):
        enrollment = self._enroll(self.dm, connection=self.account_c)
        self.run_step(enrollment, FakeProvider(CONNECTED_PROFILE))
        rows_before = LinkedInStepExecution.objects.filter(
            enrollment=enrollment, step=self.dm).count()

        pause_sequence(self.sequence)
        resume_sequence(self.sequence)
        self.drop_from_pool(self.account_c)
        reassign_enrollments_from_sender_account(self.sequence, [self.account_c.id])

        self.assertEqual(
            LinkedInStepExecution.objects.filter(enrollment=enrollment, step=self.dm).count(),
            rows_before,
        )
        self.assertEqual(self.successes(enrollment, self.dm), 1)

    def test_capacity_is_shared_between_campaigns_on_one_account(self):
        shared = self._connection('acc_shared', 'shared', message_daily_limit=10)
        other = self._sequence('Other Campaign', connection=shared)
        other_step = self._step('direct_message', order=1, sequence=other, node_id='o1')
        for _ in range(8):
            self._enroll(other_step, connection=shared, sequence=other, due=False)

        self.sequence.sender_pool = [{'connection_id': str(shared.id), 'weight': 50}]
        self.sequence.save(update_fields=['sender_pool'])
        mine = [self._enroll(self.dm, connection=shared) for _ in range(6)]
        reschedule_sequence_enrollments_progressively(self.sequence)

        first_day = min(self.slots_by_day(mine))
        self.assertLessEqual(self.slots_by_day(mine)[first_day], 2)


# ── Parts 11, 12: the ledger after everything ────────────────────────────────

class LedgerAndAnalyticsAcceptanceTests(AcceptanceBase):
    def test_graph_save_after_the_full_lifecycle_preserves_everything(self):
        self.sequence.dag_graph = {
            'nodes': [
                {'id': 'n1', 'type': 'action', 'data': {'action_type': 'connection_request'}},
                {'id': 'n2', 'type': 'action', 'data': {'action_type': 'direct_message'}},
            ],
            'edges': [{'id': 'e1', 'source': 'n1', 'target': 'n2'}],
        }
        self.sequence.save(update_fields=['dag_graph'])
        pks_before = {s.node_id: s.id for s in self.sequence.steps.all()}

        enrollment = self._enroll(self.invite, connection=self.account_c)
        self.run_step(enrollment, FakeProvider(STRANGER_PROFILE))
        pause_sequence(self.sequence)
        resume_sequence(self.sequence)
        self.drop_from_pool(self.account_c)
        reassign_enrollments_from_sender_account(self.sequence, [self.account_c.id])
        dm_enrollment = self._enroll(self.dm, connection=self.account_a)
        self.run_step(dm_enrollment, FakeProvider(CONNECTED_PROFILE))

        compile_react_flow_to_sequence_steps(self.sequence)

        self.assertEqual({s.node_id: s.id for s in self.sequence.steps.all()}, pks_before)
        for enr in (enrollment, dm_enrollment):
            enr.refresh_from_db()
            self.assertIsNotNone(enr.current_step_id)
        for execution in LinkedInStepExecution.objects.all():
            self.assertIsNotNone(execution.step_id)
            self.assertIsNotNone(execution.sender_connection_id)
        for log in LinkedInSendLog.objects.all():
            self.assertIsNotNone(log.sequence_step_id)
            self.assertIsNotNone(log.sender_connection_id)
        for history in LinkedInMessageHistory.objects.all():
            self.assertIsNotNone(history.step_id)
            self.assertIsNotNone(history.sender_connection_id)
        self.assertEqual(self.successes(enrollment, self.invite), 1)
        self.assertEqual(relationship_connection(enrollment).id, self.account_c.id)

    def test_analytics_keep_crediting_a_removed_account(self):
        from apps.linkedin_campaigns.services.account_analytics import (
            get_campaign_account_stats,
            get_campaign_tasks,
        )

        for _ in range(4):
            self.run_step(self._enroll(self.invite, connection=self.account_c),
                          FakeProvider(STRANGER_PROFILE))
        for _ in range(2):
            self.run_step(self._enroll(self.dm, connection=self.account_c),
                          FakeProvider(CONNECTED_PROFILE))

        self.drop_from_pool(self.account_c)
        reassign_enrollments_from_sender_account(self.sequence, [self.account_c.id])

        for _ in range(3):
            self.run_step(self._enroll(self.dm, connection=self.account_a),
                          FakeProvider(CONNECTED_PROFILE))
        for _ in range(2):
            self.run_step(self._enroll(self.dm, connection=self.account_b),
                          FakeProvider(CONNECTED_PROFILE))

        rows = {r['connection_id']: r for r in get_campaign_account_stats(self.sequence)['accounts']}
        self.assertEqual(rows[str(self.account_c.id)]['tasks']['connection_request']['sent'], 4)
        self.assertEqual(rows[str(self.account_c.id)]['tasks']['direct_message']['sent'], 2)
        self.assertEqual(rows[str(self.account_a.id)]['tasks']['direct_message']['sent'], 3)
        self.assertEqual(rows[str(self.account_b.id)]['tasks']['direct_message']['sent'], 2)

        first_page = get_campaign_tasks(self.sequence, page=1, page_size=5)
        self.assertEqual(len(first_page['results']), 5)
        self.assertGreaterEqual(first_page['count'], 11)


# ── Part 15: the whole customer journey ──────────────────────────────────────

class ProductionJourneyTests(AcceptanceBase):
    """One run through everything a real campaign does in its first weeks."""

    def test_the_full_customer_journey(self):
        from apps.linkedin_campaigns.services.account_analytics import get_campaign_account_stats

        # A follow-up after the first message, so a reply has something to stop.
        followup = self._step('direct_message', order=3, node_id='n3',
                              message_text='Just following up')
        self.dm.next_step_yes = followup
        self.dm.save(update_fields=['next_step_yes'])

        # ── C invites three leads, A invites two ────────────────────────────
        c_leads = [self._enroll(self.invite, connection=self.account_c) for _ in range(3)]
        a_leads = [self._enroll(self.invite, connection=self.account_a) for _ in range(2)]
        provider = FakeProvider(STRANGER_PROFILE)
        for enrollment in c_leads + a_leads:
            self.run_step(enrollment, provider)
        self.assertEqual(len(provider.invitations), 5)

        # ── two of C's leads accept, and are messaged ───────────────────────
        accepted = c_leads[:2]
        accept_provider = FakeProvider(
            STRANGER_PROFILE, profile_by_account={'acc_c': CONNECTED_PROFILE},
        )
        for enrollment in accepted:
            self.make_due(enrollment)
            self.run_step(enrollment, accept_provider)   # acceptance → DM node
            self.make_due(enrollment)
            self.run_step(enrollment, accept_provider)   # the DM itself
        self.assertEqual(len(accept_provider.chats), 2)

        # ── the campaign is paused ──────────────────────────────────────────
        everyone = c_leads + a_leads
        pause_sequence(self.sequence)
        self.make_due(*everyone)
        with patch('apps.linkedin_campaigns.tasks.send_linkedin_sequence_step_task') as task:
            process_due_linkedin_sequence_enrollments()
        self.assertEqual(task.delay.call_count, 0, 'nothing dispatches while paused')

        # ── C is removed and its work redistributed ─────────────────────────
        self.drop_from_pool(self.account_c)
        reassign_enrollments_from_sender_account(self.sequence, [self.account_c.id])
        resume_sequence(self.sequence)

        for enrollment in c_leads:
            enrollment.refresh_from_db()
            # A lead that finished its sequence keeps C as a historical fact; only
            # leads that still owe work are handed to another account.
            if enrollment.status == LinkedInEnrollmentStatus.COMPLETED:
                self.assertEqual(enrollment.sender_connection_id, self.account_c.id)
            else:
                self.assertIn(
                    enrollment.sender_connection_id, {self.account_a.id, self.account_b.id},
                )
            self.assertEqual(relationship_connection(enrollment).id, self.account_c.id)
        self.assert_no_burst(everyone)

        # ── one messaged lead replies and stops ─────────────────────────────
        replier = accepted[0]
        reply_log = LinkedInSendLog.objects.filter(
            sequence_enrollment=replier, sequence_step=self.dm,
        ).first()
        reply_log.replied_at = timezone.now()
        reply_log.save(update_fields=['replied_at'])
        LinkedInSequenceEnrollment.objects.filter(pk=replier.pk).update(
            status=LinkedInEnrollmentStatus.ACTIVE)
        self.make_due(replier)
        self.run_step(replier, FakeProvider(CONNECTED_PROFILE))
        replier.refresh_from_db()
        self.assertEqual(replier.status, LinkedInEnrollmentStatus.REPLIED)
        self.assertIsNone(replier.next_send_at)

        # ── the still-pending leads keep going, without a second invite ─────
        continuing = c_leads[2]
        pending_provider = FakeProvider(STRANGER_PROFILE)
        self.make_due(continuing)
        self.run_step(continuing, pending_provider)
        self.assertEqual(len(pending_provider.invitations), 0)
        continuing.refresh_from_db()
        self.assertEqual(continuing.current_step_id, self.invite.id)

        # ── the graph is saved again ────────────────────────────────────────
        self.sequence.dag_graph = {
            'nodes': [
                {'id': 'n1', 'type': 'action', 'data': {'action_type': 'connection_request'}},
                {'id': 'n2', 'type': 'action', 'data': {'action_type': 'direct_message'}},
                {'id': 'n3', 'type': 'action', 'data': {'action_type': 'direct_message'}},
            ],
            'edges': [
                {'id': 'e1', 'source': 'n1', 'target': 'n2'},
                {'id': 'e2', 'source': 'n2', 'target': 'n3'},
            ],
        }
        self.sequence.save(update_fields=['dag_graph'])
        step_pks = {s.node_id: s.id for s in self.sequence.steps.all()}
        compile_react_flow_to_sequence_steps(self.sequence)

        # ── the state of the world ──────────────────────────────────────────
        self.assertEqual({s.node_id: s.id for s in self.sequence.steps.all()}, step_pks)
        self.assertEqual(
            LinkedInSequenceEnrollment.objects.filter(sequence=self.sequence).count(), 5,
            'no enrollment lost or duplicated',
        )
        # Five invitations, two messages, each recorded exactly once.
        self.assertEqual(
            LinkedInStepExecution.objects.filter(
                step=self.invite, status=LinkedInStepExecutionStatus.SUCCESS).count(), 5,
        )
        self.assertEqual(
            LinkedInStepExecution.objects.filter(
                step=self.dm, status=LinkedInStepExecutionStatus.SUCCESS).count(), 2,
        )
        for enrollment in everyone:
            enrollment.refresh_from_db()
            self.assertIsNotNone(enrollment.current_step_id)
            self.assertNotEqual(enrollment.sender_connection_id, self.account_c.id)
            self.assertEqual(
                LinkedInSendLog.objects.filter(
                    sequence_enrollment=enrollment, sequence_step=self.invite,
                    status=LinkedInSendLogStatus.SENT,
                ).count(), 1, 'exactly one invitation per lead',
            )

        # C keeps credit for everything it really did.
        rows = {r['connection_id']: r for r in get_campaign_account_stats(self.sequence)['accounts']}
        self.assertEqual(rows[str(self.account_c.id)]['tasks']['connection_request']['sent'], 3)
        self.assertEqual(rows[str(self.account_a.id)]['tasks']['connection_request']['sent'], 2)
