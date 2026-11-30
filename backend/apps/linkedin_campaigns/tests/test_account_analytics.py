from datetime import timedelta

from django.test import TestCase
from django.utils import timezone

from apps.leads.models.lead import Lead
from apps.leads.models.person import Person
from apps.workspaces.models import Workspace
from apps.linkedin_campaigns.models import (
    LinkedInConnection,
    LinkedInConnectionStatus,
    LinkedInEnrollmentStatus,
    LinkedInSequence,
    LinkedInSequenceActionType,
    LinkedInSequenceEnrollment,
    LinkedInSequenceStep,
    LinkedInStepExecution,
    LinkedInStepExecutionStatus,
)
from apps.linkedin_campaigns.services.account_analytics import (
    get_campaign_account_stats,
    get_campaign_tasks,
)


class LinkedInAccountAnalyticsTests(TestCase):
    """Two accounts, four leads, a mix of sent/pending/failed tasks."""

    def setUp(self):
        self.workspace = Workspace.objects.create(name='LI Analytics WS', slug='li-analytics')

        self.conn_a = LinkedInConnection.objects.create(
            workspace=self.workspace,
            unipile_account_id='acct-a',
            label='Account A',
            linkedin_username='account-a',
            status=LinkedInConnectionStatus.CONNECTED,
        )
        self.conn_b = LinkedInConnection.objects.create(
            workspace=self.workspace,
            unipile_account_id='acct-b',
            label='Account B',
            linkedin_username='account-b',
            status=LinkedInConnectionStatus.CONNECTED,
        )

        self.sequence = LinkedInSequence.objects.create(
            workspace=self.workspace,
            name='Analytics Campaign',
            sender_connection=self.conn_a,
            sender_pool=[
                {'connection_id': str(self.conn_a.id), 'weight': 50},
                {'connection_id': str(self.conn_b.id), 'weight': 50},
            ],
        )

        self.invite_step = LinkedInSequenceStep.objects.create(
            sequence=self.sequence,
            step_order=1,
            action_type=LinkedInSequenceActionType.CONNECTION_REQUEST,
        )
        self.message_step = LinkedInSequenceStep.objects.create(
            sequence=self.sequence,
            step_order=2,
            action_type=LinkedInSequenceActionType.MESSAGE,
        )

        self.leads = []
        for idx in range(4):
            person = Person.objects.create(
                primary_email=f'lead{idx}@ex.com', full_name=f'Lead {idx}'
            )
            self.leads.append(
                Lead.objects.create(
                    workspace=self.workspace,
                    person=person,
                    email=f'lead{idx}@ex.com',
                    first_name=f'Lead{idx}',
                    display_name=f'Lead {idx}',
                    company='Acme' if idx % 2 == 0 else 'Globex',
                    linkedin_url=f'https://www.linkedin.com/in/lead-{idx}',
                )
            )

        # Leads 0/1 -> Account A, leads 2/3 -> Account B.
        self.enrollments = []
        for idx, lead in enumerate(self.leads):
            self.enrollments.append(
                LinkedInSequenceEnrollment.objects.create(
                    sequence=self.sequence,
                    lead=lead,
                    sender_connection=self.conn_a if idx < 2 else self.conn_b,
                    current_step=self.invite_step,
                    current_step_order=1,
                    status=LinkedInEnrollmentStatus.ACTIVE,
                )
            )

        now = timezone.now()

        def make_exec(enrollment, step, connection, status, attempt=1, minutes=0):
            return LinkedInStepExecution.objects.create(
                workspace=self.workspace,
                sequence=self.sequence,
                enrollment=enrollment,
                step=step,
                sender_connection=connection,
                scheduled_at=now + timedelta(minutes=minutes),
                completed_at=(
                    now + timedelta(minutes=minutes)
                    if status != LinkedInStepExecutionStatus.SCHEDULED
                    else None
                ),
                status=status,
                attempt_number=attempt,
            )

        # Account A: invite sent + invite pending, one message sent.
        make_exec(self.enrollments[0], self.invite_step, self.conn_a,
                  LinkedInStepExecutionStatus.SUCCESS, minutes=1)
        make_exec(self.enrollments[0], self.message_step, self.conn_a,
                  LinkedInStepExecutionStatus.SUCCESS, minutes=2)
        make_exec(self.enrollments[1], self.invite_step, self.conn_a,
                  LinkedInStepExecutionStatus.SCHEDULED, minutes=3)

        # Account B: one invite failed, one message pending.
        make_exec(self.enrollments[2], self.invite_step, self.conn_b,
                  LinkedInStepExecutionStatus.FAILED, minutes=4)
        make_exec(self.enrollments[3], self.message_step, self.conn_b,
                  LinkedInStepExecutionStatus.SCHEDULED, minutes=5)

    def _account(self, stats, label):
        return next(row for row in stats['accounts'] if row['label'] == label)

    def test_leads_are_counted_per_linkedin_account(self):
        stats = get_campaign_account_stats(self.sequence)

        self.assertEqual(len(stats['accounts']), 2)
        self.assertEqual(self._account(stats, 'Account A')['leads_assigned'], 2)
        self.assertEqual(self._account(stats, 'Account B')['leads_assigned'], 2)
        self.assertEqual(stats['totals']['leads_assigned'], 4)
        self.assertIsNone(stats['unassigned'])

    def test_tasks_split_by_action_type_and_state(self):
        stats = get_campaign_account_stats(self.sequence)
        account_a = self._account(stats, 'Account A')

        self.assertEqual(account_a['tasks']['connection_request']['assigned'], 2)
        self.assertEqual(account_a['tasks']['connection_request']['sent'], 1)
        self.assertEqual(account_a['tasks']['connection_request']['pending'], 1)
        self.assertEqual(account_a['tasks']['direct_message']['assigned'], 1)
        self.assertEqual(account_a['tasks']['direct_message']['sent'], 1)
        self.assertEqual(account_a['tasks']['inmail']['assigned'], 0)
        self.assertEqual(account_a['totals']['sent'], 2)
        self.assertEqual(account_a['totals']['pending'], 1)
        self.assertEqual(account_a['totals']['failed'], 0)

        account_b = self._account(stats, 'Account B')
        self.assertEqual(account_b['totals']['failed'], 1)
        self.assertEqual(account_b['totals']['pending'], 1)
        self.assertEqual(account_b['totals']['sent'], 0)

        self.assertEqual(stats['totals']['tasks']['assigned'], 5)

    def test_removed_leads_drop_out_of_lead_counts(self):
        enrollment = self.enrollments[1]
        enrollment.status = LinkedInEnrollmentStatus.REMOVED
        enrollment.save(update_fields=['status'])

        stats = get_campaign_account_stats(self.sequence)
        self.assertEqual(self._account(stats, 'Account A')['leads_assigned'], 1)
        # Their already-materialised task stays in the ledger.
        self.assertEqual(stats['totals']['tasks']['assigned'], 5)

    def test_task_table_paginates_in_scheduled_order(self):
        first = get_campaign_tasks(self.sequence, page=1, page_size=2)

        self.assertEqual(first['count'], 5)
        self.assertEqual(first['total_pages'], 3)
        self.assertTrue(first['has_next'])
        self.assertFalse(first['has_previous'])
        self.assertEqual([t['task_number'] for t in first['results']], [1, 2])
        self.assertEqual(first['status_counts'], {
            'pending': 2, 'sent': 2, 'failed': 1, 'skipped': 0,
        })

        scheduled = [t['scheduled_at'] for t in first['results']]
        self.assertEqual(scheduled, sorted(scheduled))

        second = get_campaign_tasks(self.sequence, page=2, page_size=2)
        self.assertEqual([t['task_number'] for t in second['results']], [3, 4])
        self.assertTrue(second['has_previous'])

    def test_task_rows_carry_lead_account_and_action(self):
        page = get_campaign_tasks(self.sequence, page=1, page_size=25)
        row = page['results'][0]

        self.assertEqual(row['lead_name'], 'Lead 0')
        self.assertEqual(row['account_label'], 'Account A')
        self.assertEqual(row['action_label'], 'Connection Request')
        self.assertEqual(row['action_bucket'], 'connection_request')
        self.assertEqual(row['status'], 'sent')
        self.assertIsNotNone(row['sent_at'])
        self.assertEqual(row['step_order'], 1)

    def test_task_filters(self):
        by_account = get_campaign_tasks(
            self.sequence, connection_id=str(self.conn_b.id), page_size=25
        )
        self.assertEqual(by_account['count'], 2)
        self.assertTrue(
            all(r['connection_id'] == str(self.conn_b.id) for r in by_account['results'])
        )

        by_status = get_campaign_tasks(self.sequence, task_status='pending', page_size=25)
        self.assertEqual(by_status['count'], 2)
        self.assertTrue(all(r['status'] == 'pending' for r in by_status['results']))

        by_action = get_campaign_tasks(self.sequence, action='direct_message', page_size=25)
        self.assertEqual(by_action['count'], 2)
        self.assertTrue(
            all(r['action_bucket'] == 'direct_message' for r in by_action['results'])
        )

        by_search = get_campaign_tasks(self.sequence, search='Lead 3', page_size=25)
        self.assertEqual(by_search['count'], 1)
        self.assertEqual(by_search['results'][0]['lead_name'], 'Lead 3')

    def test_pending_tasks_with_no_account_land_in_unassigned(self):
        # A step queued before any account was resolved for it.
        LinkedInStepExecution.objects.create(
            workspace=self.workspace,
            sequence=self.sequence,
            enrollment=self.enrollments[1],
            step=self.message_step,
            sender_connection=None,
            scheduled_at=timezone.now(),
            status=LinkedInStepExecutionStatus.SCHEDULED,
            attempt_number=1,
        )

        stats = get_campaign_account_stats(self.sequence)
        self.assertIsNotNone(stats['unassigned'])
        self.assertEqual(stats['unassigned']['totals']['pending'], 1)

        page = get_campaign_tasks(self.sequence, connection_id='unassigned', page_size=25)
        self.assertEqual(page['count'], 1)
        self.assertEqual(page['results'][0]['account_label'], 'Unassigned')

    def test_empty_campaign_returns_an_empty_first_page(self):
        empty = LinkedInSequence.objects.create(
            workspace=self.workspace, name='Empty Campaign'
        )
        page = get_campaign_tasks(empty)

        self.assertEqual(page['count'], 0)
        self.assertEqual(page['page'], 1)
        self.assertEqual(page['results'], [])
        self.assertFalse(page['has_next'])
class LinkedInTaskLedgerDedupeTests(TestCase):
    """One lead, three steps: the ledger must show three tasks, not one per attempt."""

    def setUp(self):
        self.workspace = Workspace.objects.create(name='LI Dedupe WS', slug='li-dedupe')
        self.connection = LinkedInConnection.objects.create(
            workspace=self.workspace,
            unipile_account_id='acct-dedupe',
            label='Mohan LinkedIn',
            linkedin_username='mohan',
            status=LinkedInConnectionStatus.CONNECTED,
        )
        self.sequence = LinkedInSequence.objects.create(
            workspace=self.workspace,
            name='Dedupe Campaign',
            sender_connection=self.connection,
        )
        self.step_check = LinkedInSequenceStep.objects.create(
            sequence=self.sequence, step_order=1,
            action_type=LinkedInSequenceActionType.CHECK_CONNECTION,
        )
        self.step_dm_1 = LinkedInSequenceStep.objects.create(
            sequence=self.sequence, step_order=2,
            action_type=LinkedInSequenceActionType.MESSAGE,
        )
        self.step_dm_2 = LinkedInSequenceStep.objects.create(
            sequence=self.sequence, step_order=3,
            action_type=LinkedInSequenceActionType.MESSAGE,
        )

        lead = Lead.objects.create(
            workspace=self.workspace,
            person=Person.objects.create(primary_email='s@ex.com', full_name='Sharath Babu'),
            email='s@ex.com',
            first_name='Sharath',
            display_name='Sharath Babu',
            company='MathiVerse',
            linkedin_url='https://www.linkedin.com/in/sharath',
        )
        self.enrollment = LinkedInSequenceEnrollment.objects.create(
            sequence=self.sequence, lead=lead, sender_connection=self.connection,
            current_step=self.step_dm_2, current_step_order=3,
            status=LinkedInEnrollmentStatus.ACTIVE,
        )

        now = timezone.now()

        def add(step, status, attempt, minutes):
            LinkedInStepExecution.objects.create(
                workspace=self.workspace, sequence=self.sequence,
                enrollment=self.enrollment, step=step, sender_connection=self.connection,
                scheduled_at=now + timedelta(minutes=minutes),
                completed_at=(
                    None if status == LinkedInStepExecutionStatus.SCHEDULED
                    else now + timedelta(minutes=minutes)
                ),
                status=status, attempt_number=attempt,
            )

        # Legacy shape: the scheduler parked two attempts on step 1, and the send on
        # step 2 was written as a second row beside its still-SCHEDULED one.
        add(self.step_check, LinkedInStepExecutionStatus.SCHEDULED, 1, 0)
        add(self.step_check, LinkedInStepExecutionStatus.SCHEDULED, 2, 0)
        add(self.step_dm_1, LinkedInStepExecutionStatus.SCHEDULED, 1, 2)
        add(self.step_dm_1, LinkedInStepExecutionStatus.SUCCESS, 2, 2)
        add(self.step_dm_2, LinkedInStepExecutionStatus.SCHEDULED, 1, 4)

    def test_repeated_attempts_collapse_to_one_task_per_step(self):
        page = get_campaign_tasks(self.sequence, page_size=25)

        self.assertEqual(page['count'], 3)
        self.assertEqual(
            [row['step_order'] for row in page['results']], [1, 2, 3]
        )
        self.assertEqual(
            [row['status'] for row in page['results']], ['pending', 'sent', 'pending']
        )
        self.assertEqual(page['status_counts']['pending'], 2)
        self.assertEqual(page['status_counts']['sent'], 1)

    def test_a_sent_step_is_never_reported_as_pending(self):
        # The SUCCESS row wins even when a stale SCHEDULED attempt outranks it.
        LinkedInStepExecution.objects.create(
            workspace=self.workspace, sequence=self.sequence,
            enrollment=self.enrollment, step=self.step_dm_1,
            sender_connection=self.connection,
            scheduled_at=timezone.now(), status=LinkedInStepExecutionStatus.SCHEDULED,
            attempt_number=3,
        )
        page = get_campaign_tasks(self.sequence, page_size=25)

        self.assertEqual(page['count'], 3)
        dm_task = next(r for r in page['results'] if r['step_order'] == 2)
        self.assertEqual(dm_task['status'], 'sent')

    def test_account_card_counts_match_the_task_ledger(self):
        stats = get_campaign_account_stats(self.sequence)
        account = stats['accounts'][0]

        self.assertEqual(account['leads_assigned'], 1)
        self.assertEqual(account['tasks']['direct_message']['assigned'], 2)
        self.assertEqual(account['tasks']['direct_message']['sent'], 1)
        self.assertEqual(account['tasks']['direct_message']['pending'], 1)
        self.assertEqual(account['tasks']['connection_request']['assigned'], 0)
        self.assertEqual(account['tasks']['other']['assigned'], 1)
        self.assertEqual(account['totals']['assigned'], 3)
        self.assertEqual(account['totals']['pending'], 2)
