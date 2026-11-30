from unittest import TestCase
from unittest.mock import Mock, patch

from apps.email_campaigns.services.outlook_adapter import (
    GRAPH_LIST_UNSUBSCRIBE_PROP,
    send_outlook_message,
)


class OutlookAdapterTests(TestCase):
    @patch('apps.email_campaigns.services.outlook_adapter.requests.post')
    def test_maps_list_unsubscribe_to_extended_property(self, mock_post):
        created = Mock()
        created.status_code = 201
        created.json.return_value = {
            'id': 'msg-1',
            'conversationId': 'conv-1',
            'internetMessageId': '<m1@x>',
        }

        sent = Mock()
        sent.status_code = 202
        mock_post.side_effect = [created, sent]

        send_outlook_message(
            'tok',
            to_email='lead@example.com',
            subject='Hello',
            html='<p>Hi</p>',
            extra_headers={
                'List-Unsubscribe': '<https://example.com/unsub>',
                'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
            },
        )

        payload = mock_post.call_args_list[0].kwargs['json']
        self.assertNotIn('internetMessageHeaders', payload)
        self.assertEqual(
            payload['singleValueExtendedProperties'],
            [
                {
                    'id': GRAPH_LIST_UNSUBSCRIBE_PROP,
                    'value': '<https://example.com/unsub>',
                }
            ],
        )

    @patch('apps.email_campaigns.services.outlook_adapter.requests.post')
    def test_retries_bare_payload_on_any_400_with_extras(self, mock_post):
        bad = Mock()
        bad.status_code = 400
        bad.text = (
            "The internet message header name 'List-Unsubscribe' "
            "should start with 'x-' or 'X-'."
        )
        bad.json.return_value = {
            'error': {
                'code': 'InvalidInternetMessageHeader',
                'message': bad.text,
            }
        }

        created = Mock()
        created.status_code = 201
        created.json.return_value = {
            'id': 'msg-2',
            'conversationId': 'conv-2',
            'internetMessageId': '<m2@x>',
        }

        sent = Mock()
        sent.status_code = 202
        mock_post.side_effect = [bad, created, sent]

        out = send_outlook_message(
            'tok',
            to_email='lead@example.com',
            subject='Hello',
            html='<p>Hi</p>',
            extra_headers={'List-Unsubscribe': '<https://example.com/unsub>'},
        )

        self.assertEqual(out['provider_message_id'], 'msg-2')
        first_payload = mock_post.call_args_list[0].kwargs['json']
        second_payload = mock_post.call_args_list[1].kwargs['json']
        self.assertIn('singleValueExtendedProperties', first_payload)
        self.assertNotIn('singleValueExtendedProperties', second_payload)
        self.assertNotIn('internetMessageHeaders', second_payload)

    @patch('apps.email_campaigns.services.outlook_adapter.requests.post')
    def test_create_payload_omits_internet_message_id(self, mock_post):
        created = Mock()
        created.status_code = 201
        created.json.return_value = {
            'id': 'msg-3',
            'conversationId': 'conv-3',
            'internetMessageId': '<assigned-by-graph@x>',
        }

        sent = Mock()
        sent.status_code = 202
        mock_post.side_effect = [created, sent]

        send_outlook_message(
            'tok',
            to_email='lead@example.com',
            subject='Hello',
            html='<p>Hi</p>',
        )

        payload = mock_post.call_args_list[0].kwargs['json']
        self.assertNotIn('internetMessageId', payload)

    @patch('apps.email_campaigns.services.outlook_adapter.requests.post')
    def test_allows_x_prefixed_custom_headers(self, mock_post):
        created = Mock()
        created.status_code = 201
        created.json.return_value = {
            'id': 'msg-4',
            'conversationId': 'conv-4',
            'internetMessageId': '<m4@x>',
        }
        sent = Mock()
        sent.status_code = 202
        mock_post.side_effect = [created, sent]

        send_outlook_message(
            'tok',
            to_email='lead@example.com',
            subject='Hello',
            html='<p>Hi</p>',
            extra_headers={'X-Campaign-Id': 'abc'},
        )

        payload = mock_post.call_args_list[0].kwargs['json']
        self.assertEqual(
            payload['internetMessageHeaders'],
            [{'name': 'X-Campaign-Id', 'value': 'abc'}],
        )


class OutlookReplyMatchTests(TestCase):
    @patch('apps.email_campaigns.services.outlook_adapter.requests.get')
    def test_sent_items_copy_is_not_a_reply(self, mock_get):
        """Same MIME id with a different Graph id must not count as replied."""
        from apps.email_campaigns.services.outlook_adapter import find_outlook_reply

        mock_resp = Mock()
        mock_resp.status_code = 200
        mock_resp.ok = True
        mock_resp.json.return_value = {
            'value': [
                {
                    'id': 'graph-sent-copy',
                    'internetMessageId': '<out@pana.space>',
                    'from': {
                        'emailAddress': {
                            'address': 'sales@pana.space',
                            'name': 'Sales',
                        }
                    },
                    'internetMessageHeaders': [],
                    'subject': 'Hello',
                    'bodyPreview': 'Hi',
                    'body': {'contentType': 'Text', 'content': 'Hi'},
                }
            ]
        }
        mock_get.return_value = mock_resp

        found = find_outlook_reply(
            'tok',
            conversation_id='conv-1',
            our_provider_message_id='graph-create-id',
            our_mime_message_id='<out@pana.space>',
            lead_email='lead@example.com',
        )
        self.assertIsNone(found)

    @patch('apps.email_campaigns.services.outlook_adapter.requests.get')
    def test_real_threaded_reply_from_lead_matches(self, mock_get):
        from apps.email_campaigns.services.outlook_adapter import find_outlook_reply

        mock_resp = Mock()
        mock_resp.status_code = 200
        mock_resp.ok = True
        mock_resp.json.return_value = {
            'value': [
                {
                    'id': 'our-send',
                    'internetMessageId': '<out@pana.space>',
                    'from': {
                        'emailAddress': {'address': 'sales@pana.space'}
                    },
                    'internetMessageHeaders': [],
                    'subject': 'Hello',
                    'bodyPreview': '',
                    'body': {},
                },
                {
                    'id': 'their-reply',
                    'internetMessageId': '<reply@example.com>',
                    'from': {
                        'emailAddress': {
                            'address': 'lead@example.com',
                            'name': 'Lead',
                        }
                    },
                    'internetMessageHeaders': [
                        {'name': 'In-Reply-To', 'value': '<out@pana.space>'},
                        {'name': 'References', 'value': '<out@pana.space>'},
                    ],
                    'subject': 'Re: Hello',
                    'bodyPreview': 'Thanks',
                    'body': {'contentType': 'Text', 'content': 'Thanks'},
                    'receivedDateTime': '2026-08-20T10:00:00Z',
                },
            ]
        }
        mock_get.return_value = mock_resp

        found = find_outlook_reply(
            'tok',
            conversation_id='conv-1',
            our_provider_message_id='our-send',
            our_mime_message_id='<out@pana.space>',
            lead_email='lead@example.com',
        )
        self.assertIsNotNone(found)
        self.assertEqual(found['provider_message_id'], 'their-reply')
        self.assertEqual(found['from_email'], 'lead@example.com')
