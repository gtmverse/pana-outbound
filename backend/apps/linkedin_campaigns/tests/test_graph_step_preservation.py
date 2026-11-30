"""Saving the campaign canvas must not rewrite the campaign's history.

Steps are the anchor for everything a campaign has done: step executions cascade
off a step, and both `enrollment.current_step` and `LinkedInSendLog.sequence_step`
are SET_NULL. Compilation used to delete every step and build them again, so an
unrelated canvas save wiped the task ledger, dropped every lead back to step one
and broke the (enrollment, step) key that stops a message going out twice.

Compilation now matches nodes on their React Flow `node_id` and updates in place.
"""

from django.test import TestCase
from django.utils import timezone

from apps.leads.models.lead import Lead
from apps.leads.models.person import Person
from apps.linkedin_campaigns.models import (
    LinkedInConnection,
    LinkedInConnectionStatus,
    LinkedInEnrollmentStatus,
    LinkedInMessageDirection,
    LinkedInMessageHistory,
    LinkedInSendLog,
    LinkedInSendLogStatus,
    LinkedInSequence,
    LinkedInSequenceEnrollment,
    LinkedInSequenceStatus,
    LinkedInSequenceStep,
    LinkedInSequenceTriggerType,
    LinkedInStepExecution,
    LinkedInStepExecutionStatus,
)
from apps.linkedin_campaigns.services.sequence_engine import (
    compile_react_flow_to_sequence_steps,
)
from apps.workspaces.models import Workspace


def _graph(*nodes_and_edges):
    nodes, edges = nodes_and_edges
    return {'nodes': nodes, 'edges': edges}


TWO_NODE_GRAPH = _graph(
    [
        {'id': 'n1', 'type': 'action', 'data': {'action_type': 'connection_request', 'message_text': 'Hi'}},
        {'id': 'n2', 'type': 'action', 'data': {'action_type': 'direct_message', 'message_text': 'Follow up'}},
    ],
    [{'id': 'e1', 'source': 'n1', 'target': 'n2'}],
)


class GraphSavePreservesStepsTests(TestCase):
    def setUp(self):
        self.workspace = Workspace.objects.create(name='Graph WS')
        self.connection = LinkedInConnection.objects.create(
            workspace=self.workspace,
            unipile_account_id='acc_graph',
            linkedin_username='graph_sender',
            status=LinkedInConnectionStatus.CONNECTED,
            is_default=True,
        )
        self.sequence = LinkedInSequence.objects.create(
            workspace=self.workspace,
            sender_connection=self.connection,
            name='Graph Campaign',
            status=LinkedInSequenceStatus.ACTIVE,
            trigger_type=LinkedInSequenceTriggerType.MANUAL_ENROLLMENT,
            dag_graph=TWO_NODE_GRAPH,
        )
        compile_react_flow_to_sequence_steps(self.sequence)
        self.step_one = LinkedInSequenceStep.objects.get(sequence=self.sequence, node_id='n1')
        self.step_two = LinkedInSequenceStep.objects.get(sequence=self.sequence, node_id='n2')

    def _lead(self, idx=1):
        email = f'graph_lead_{idx}@x.com'
        return Lead.objects.create(
            workspace=self.workspace,
            person=Person.objects.create(primary_email=email, full_name=f'Graph Lead {idx}'),
            email=email,
            first_name=f'Graph{idx}',
            linkedin_url=f'https://linkedin.com/in/graph-lead-{idx}',
            consent_given=True,
        )

    def _lead_mid_sequence(self):
        """A lead that finished step one and is now waiting on step two."""
        lead = self._lead()
        enrollment = LinkedInSequenceEnrollment.objects.create(
            sequence=self.sequence,
            lead=lead,
            sender_connection=self.connection,
            status=LinkedInEnrollmentStatus.CONNECTION_SENT,
            current_step=self.step_two,
            current_step_order=self.step_two.step_order,
            next_send_at=timezone.now(),
        )
        execution = LinkedInStepExecution.objects.create(
            workspace=self.workspace,
            sequence=self.sequence,
            enrollment=enrollment,
            step=self.step_one,
            sender_connection=self.connection,
            status=LinkedInStepExecutionStatus.SUCCESS,
            attempt_number=1,
            completed_at=timezone.now(),
        )
        log = LinkedInSendLog.objects.create(
            workspace=self.workspace,
            lead=lead,
            recipient_linkedin_url=lead.linkedin_url,
            sequence_enrollment=enrollment,
            sequence_step=self.step_one,
            sender_connection=self.connection,
            status=LinkedInSendLogStatus.SENT,
            sent_at=timezone.now(),
        )
        history = LinkedInMessageHistory.objects.create(
            workspace=self.workspace,
            lead=lead,
            sequence=self.sequence,
            enrollment=enrollment,
            step=self.step_one,
            sender_connection=self.connection,
            direction=LinkedInMessageDirection.OUTBOUND,
            action_type='connection_request',
            message_text='Hi',
        )
        return enrollment, execution, log, history

    # ── tests ───────────────────────────────────────────────────────────────
    def test_saving_the_same_graph_twice_keeps_step_primary_keys(self):
        before = {s.node_id: s.id for s in self.sequence.steps.all()}

        compile_react_flow_to_sequence_steps(self.sequence)

        after = {s.node_id: s.id for s in self.sequence.steps.all()}
        self.assertEqual(after, before)

    def test_enrollment_keeps_pointing_at_the_same_step_row(self):
        enrollment, _, _, _ = self._lead_mid_sequence()

        compile_react_flow_to_sequence_steps(self.sequence)

        enrollment.refresh_from_db()
        self.assertEqual(enrollment.current_step_id, self.step_two.id)
        self.assertEqual(enrollment.current_step_order, self.step_two.step_order)
        self.assertEqual(enrollment.status, LinkedInEnrollmentStatus.CONNECTION_SENT)

    def test_execution_send_log_and_message_history_survive(self):
        _, execution, log, history = self._lead_mid_sequence()

        compile_react_flow_to_sequence_steps(self.sequence)

        execution.refresh_from_db()
        log.refresh_from_db()
        history.refresh_from_db()
        self.assertEqual(execution.step_id, self.step_one.id)
        self.assertEqual(execution.status, LinkedInStepExecutionStatus.SUCCESS)
        self.assertEqual(log.sequence_step_id, self.step_one.id)
        self.assertEqual(log.status, LinkedInSendLogStatus.SENT)
        self.assertEqual(history.step_id, self.step_one.id)

    def test_adding_a_node_does_not_recreate_the_existing_ones(self):
        before = {s.node_id: s.id for s in self.sequence.steps.all()}
        graph = _graph(
            TWO_NODE_GRAPH['nodes'] + [
                {'id': 'n3', 'type': 'action', 'data': {'action_type': 'inmail', 'message_text': 'InMail'}},
            ],
            TWO_NODE_GRAPH['edges'] + [{'id': 'e2', 'source': 'n2', 'target': 'n3'}],
        )
        self.sequence.dag_graph = graph
        self.sequence.save(update_fields=['dag_graph'])

        compile_react_flow_to_sequence_steps(self.sequence)

        after = {s.node_id: s.id for s in self.sequence.steps.all()}
        self.assertEqual(after['n1'], before['n1'])
        self.assertEqual(after['n2'], before['n2'])
        self.assertIn('n3', after)
        self.step_two.refresh_from_db()
        self.assertEqual(self.step_two.next_step_yes.node_id, 'n3')

    def test_removing_an_unused_node_leaves_the_others_alone(self):
        before = {s.node_id: s.id for s in self.sequence.steps.all()}
        self.sequence.dag_graph = _graph([TWO_NODE_GRAPH['nodes'][0]], [])
        self.sequence.save(update_fields=['dag_graph'])

        compile_react_flow_to_sequence_steps(self.sequence)

        remaining = {s.node_id: s.id for s in self.sequence.steps.all()}
        self.assertEqual(remaining, {'n1': before['n1']})
        self.step_one.refresh_from_db()
        # The edge to the deleted node is gone, not left dangling.
        self.assertIsNone(self.step_one.next_step_yes_id)

    def test_removing_a_node_that_has_history_keeps_its_row(self):
        enrollment, execution, log, _ = self._lead_mid_sequence()
        # Drop the node the lead already completed off the canvas.
        self.sequence.dag_graph = _graph([TWO_NODE_GRAPH['nodes'][1]], [])
        self.sequence.save(update_fields=['dag_graph'])

        compile_react_flow_to_sequence_steps(self.sequence)

        self.assertTrue(
            LinkedInSequenceStep.objects.filter(pk=self.step_one.pk).exists(),
            'a step with history must not be deleted',
        )
        execution.refresh_from_db()
        log.refresh_from_db()
        self.assertEqual(execution.step_id, self.step_one.id)
        self.assertEqual(log.sequence_step_id, self.step_one.id)
        enrollment.refresh_from_db()
        self.assertEqual(enrollment.current_step_id, self.step_two.id)

    def test_edited_node_content_is_updated_on_the_same_row(self):
        graph = _graph(
            [
                TWO_NODE_GRAPH['nodes'][0],
                {
                    'id': 'n2',
                    'type': 'action',
                    'data': {'action_type': 'direct_message', 'message_text': 'Rewritten copy'},
                },
            ],
            TWO_NODE_GRAPH['edges'],
        )
        self.sequence.dag_graph = graph
        self.sequence.save(update_fields=['dag_graph'])

        compile_react_flow_to_sequence_steps(self.sequence)

        self.step_two.refresh_from_db()
        self.assertEqual(self.step_two.message_text, 'Rewritten copy')
        self.assertEqual(
            LinkedInSequenceStep.objects.filter(sequence=self.sequence, node_id='n2').count(), 1
        )
