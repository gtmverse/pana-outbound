"""Saving from the campaign builder must update the existing steps, not copy them.

The builder sends each saved step as a node keyed by the step's own id (not its
node_id). Compilation used to match on node_id only, so every save created a fresh
copy of every step and kept the old ones that still held leads.
"""

from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.leads.models.lead import Lead
from apps.leads.models.person import Person
from apps.linkedin_campaigns.models import (
    LinkedInConnection,
    LinkedInConnectionStatus,
    LinkedInSequence,
    LinkedInSequenceStatus,
    LinkedInSequenceStep,
    LinkedInSequenceTriggerType,
)
from apps.linkedin_campaigns.services.sequence_engine import (
    compile_react_flow_to_sequence_steps,
)
from apps.users.models import User
from apps.workspaces.models import Workspace, WorkspaceMembership


def _builder_graph(steps):
    """The graph shape the frontend's buildSequenceGraphPayload sends."""
    nodes = [{'id': 'trigger-node', 'type': 'trigger', 'data': {'label': 'Sequence Start'}}]
    edges = [{'id': 'e_trigger', 'source': 'trigger-node', 'target': str(steps[0].id)}]
    for step in steps:
        nodes.append({
            'id': str(step.id),
            'type': 'action',
            'data': {
                'id': str(step.id),
                'node_id': step.node_id,
                'action_type': step.action_type,
                'message_text': step.message_text,
                'scheduled_at': step.scheduled_at.isoformat() if step.scheduled_at else None,
            },
        })
        if step.next_step_yes_id:
            edges.append({
                'id': f'e_{step.id}',
                'source': str(step.id),
                'target': str(step.next_step_yes_id),
                'sourceHandle': 'accepted',
            })
    return {'nodes': nodes, 'edges': edges}


@override_settings(PLAN_ENFORCEMENT_MODE='off')
class BuilderSaveTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email='builder@x.com', password='SecurePass123!', name='Builder'
        )
        self.workspace = Workspace.objects.create(name='Builder WS', owner=self.user)
        WorkspaceMembership.objects.get_or_create(
            workspace=self.workspace, user=self.user,
            defaults={'role': 'admin', 'is_active': True},
        )
        connection = LinkedInConnection.objects.create(
            workspace=self.workspace,
            unipile_account_id='acc_builder',
            linkedin_username='builder_sender',
            status=LinkedInConnectionStatus.CONNECTED,
            is_default=True,
        )
        self.sequence = LinkedInSequence.objects.create(
            workspace=self.workspace,
            sender_connection=connection,
            name='Builder Campaign',
            status=LinkedInSequenceStatus.DRAFT,
            trigger_type=LinkedInSequenceTriggerType.MANUAL_ENROLLMENT,
            timezone='Asia/Kolkata',
            dag_graph={
                'nodes': [
                    {'id': 'n1', 'type': 'action', 'data': {
                        'action_type': 'connection_request', 'message_text': 'Hi',
                        'date': '2026-11-10', 'time': '17:33'}},
                    {'id': 'n2', 'type': 'action', 'data': {
                        'action_type': 'direct_message', 'message_text': 'Follow up',
                        'date': '2026-11-12', 'time': '10:00'}},
                ],
                'edges': [{'id': 'e1', 'source': 'n1', 'target': 'n2'}],
            },
        )
        compile_react_flow_to_sequence_steps(self.sequence)
        self.client = APIClient()
        self.client.force_authenticate(self.user)
        self.base = f'/api/v1/{self.workspace.id}/linkedin-sequences/{self.sequence.id}/'

        leads = []
        for idx in range(3):
            email = f'builder_lead_{idx}@x.com'
            leads.append(Lead.objects.create(
                workspace=self.workspace,
                person=Person.objects.create(primary_email=email, full_name=f'Lead {idx}'),
                email=email,
                first_name=f'Lead{idx}',
                linkedin_url=f'https://linkedin.com/in/builder-lead-{idx}',
                consent_given=True,
            ))
        self.client.post(
            self.base + 'enrollments/', {'lead_ids': [str(l.id) for l in leads]}, format='json'
        )
        self.assertEqual(self.client.post(self.base + 'launch/', {}, format='json').status_code, 200)

    def _steps(self):
        return list(self.sequence.steps.order_by('step_order'))

    def _save(self, steps):
        self.sequence.refresh_from_db()
        self.sequence.dag_graph = _builder_graph(steps)
        self.sequence.save(update_fields=['dag_graph'])
        return self.client.post(self.base + 'compile-graph/', {}, format='json')

    def test_repeated_saves_keep_the_same_steps(self):
        original_ids = [step.id for step in self._steps()]

        for _ in range(3):
            response = self._save(self._steps())
            self.assertEqual(response.status_code, 200)

        self.assertEqual([step.id for step in self._steps()], original_ids)
        self.assertEqual(
            LinkedInSequenceStep.objects.filter(
                sequence=self.sequence, action_type='connection_request'
            ).count(),
            1,
        )

    def test_out_of_order_schedule_is_a_400_not_a_500(self):
        first, second = self._steps()
        first.scheduled_at = second.scheduled_at.replace(year=second.scheduled_at.year + 1)

        response = self._save([first, second])

        self.assertEqual(response.status_code, 400)
        self.assertIn('cannot be scheduled before', response.data['error'])


    def test_inserting_a_step_ahead_renumbers_without_collisions(self):
        # Every existing step moves down one place; renumbering row by row used to
        # hit the (sequence, step_order) unique constraint mid-save.
        first, second = self._steps()
        graph = _builder_graph([first, second])
        graph['nodes'].insert(1, {
            'id': 'new-node', 'type': 'action',
            'data': {'action_type': 'view_profile', 'message_text': ''},
        })
        graph['edges'][0]['target'] = 'new-node'
        graph['edges'].append({'id': 'e_new', 'source': 'new-node', 'target': str(first.id)})
        self.sequence.refresh_from_db()
        self.sequence.dag_graph = graph
        self.sequence.save(update_fields=['dag_graph'])

        response = self.client.post(self.base + 'compile-graph/', {}, format='json')

        self.assertEqual(response.status_code, 200, response.data)
        steps = self._steps()
        self.assertEqual([s.node_id for s in steps][0], 'new-node')
        self.assertEqual([s.id for s in steps[1:]], [first.id, second.id])

    def test_removed_step_with_history_does_not_block_its_number(self):
        from unittest.mock import patch

        first, second = self._steps()
        with patch(
            'apps.linkedin_campaigns.services.sequence_engine.step_has_history',
            return_value=True,
        ):
            response = self._save([second])

        self.assertEqual(response.status_code, 200, response.data)
        orders = [s.step_order for s in self._steps()]
        self.assertEqual(len(orders), len(set(orders)))

@override_settings(PLAN_ENFORCEMENT_MODE='off')
class DuplicateCampaignTests(BuilderSaveTests):
    def test_duplicate_copies_steps_and_branches_into_a_draft(self):
        response = self.client.post(self.base + 'duplicate/', {}, format='json')

        self.assertEqual(response.status_code, 201)
        clone = LinkedInSequence.objects.get(id=response.data['id'])
        self.assertEqual(clone.name, 'Builder Campaign (copy)')
        self.assertEqual(clone.status, LinkedInSequenceStatus.DRAFT)
        self.assertEqual(clone.enrollments.count(), 0)

        original = self._steps()
        copied = list(clone.steps.order_by('step_order'))
        self.assertEqual(
            [(s.action_type, s.message_text) for s in copied],
            [(s.action_type, s.message_text) for s in original],
        )
        self.assertTrue({s.id for s in copied}.isdisjoint({s.id for s in original}))
        self.assertEqual(copied[0].next_step_yes_id, copied[1].id)

    def test_duplicated_campaign_saves_without_copying_steps(self):
        clone_id = self.client.post(self.base + 'duplicate/', {}, format='json').data['id']
        self.sequence = LinkedInSequence.objects.get(id=clone_id)
        self.base = f'/api/v1/{self.workspace.id}/linkedin-sequences/{clone_id}/'
        ids = [step.id for step in self._steps()]

        self.assertEqual(self._save(self._steps()).status_code, 200)

        self.assertEqual([step.id for step in self._steps()], ids)


@override_settings(PLAN_ENFORCEMENT_MODE='off')
class CompileGraphErrorTests(BuilderSaveTests):
    def test_unexpected_failure_names_the_error(self):
        from unittest.mock import patch

        with patch(
            'apps.linkedin_campaigns.services.sequence_engine.compile_react_flow_to_sequence_steps',
            side_effect=RuntimeError('boom'),
        ), self.assertLogs('apps.linkedin_campaigns.api.views', level='ERROR'):
            response = self.client.post(self.base + 'compile-graph/', {}, format='json')

        self.assertEqual(response.status_code, 500)
        self.assertEqual(response.data['error'], "Couldn't save the sequence (RuntimeError: boom)")
