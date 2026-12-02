"""{sender_name} follows the mailbox that sends, not the lead assignee."""

from types import SimpleNamespace

from django.test import SimpleTestCase

from apps.email_campaigns.services.template_render import (
    mailbox_sender_email,
    mailbox_sender_name,
    render_email_content,
)


def _lead(*, assignee_name='Alex Assignee'):
    return SimpleNamespace(
        display_name='Jordan Lead',
        email='jordan@example.com',
        phone='',
        company='Acme',
        assigned_to=SimpleNamespace(name=assignee_name, email='alex@example.com'),
        captured_by=None,
        job_title='',
        account_id=None,
        raw_payload={},
        id=None,
        workspace_id=None,
    )


class MailboxSenderNameTests(SimpleTestCase):
    def test_uses_mailbox_display_name(self):
        mailbox = SimpleNamespace(
            display_name='Priya Sender',
            email_address='priya@example.com',
            connected_by=SimpleNamespace(name='Other User', email='other@example.com'),
        )
        self.assertEqual(mailbox_sender_name(mailbox), 'Priya Sender')

    def test_falls_back_to_connected_by_when_display_name_blank(self):
        mailbox = SimpleNamespace(
            display_name='  ',
            email_address='priya@example.com',
            connected_by=SimpleNamespace(name='Priya Connector', email='priya@example.com'),
        )
        self.assertEqual(mailbox_sender_name(mailbox), 'Priya Connector')


class RenderSenderNameTests(SimpleTestCase):
    def test_without_mailbox_keeps_lead_assignee(self):
        subject, body = render_email_content(
            subject='From {sender_name}',
            body_html='<p>{sender_name}</p>',
            lead=_lead(),
        )
        self.assertEqual(subject, 'From Alex Assignee')
        self.assertEqual(body, '<p>Alex Assignee</p>')

    def test_mailbox_overrides_assignee(self):
        mailbox = SimpleNamespace(
            display_name='Priya Sender',
            email_address='priya@example.com',
            connected_by=SimpleNamespace(name='Someone Else', email='x@example.com'),
        )
        subject, body = render_email_content(
            subject='From {sender_name}',
            body_html='<p>{sender_name} &lt;{sender_email}&gt;</p>',
            lead=_lead(),
            mailbox=mailbox,
        )
        self.assertEqual(subject, 'From Priya Sender')
        self.assertEqual(body, '<p>Priya Sender &lt;priya@example.com&gt;</p>')

    def test_each_mailbox_keeps_its_own_name(self):
        lead = _lead()
        first = SimpleNamespace(
            display_name='Priya Sender',
            email_address='priya@example.com',
            connected_by=None,
        )
        second = SimpleNamespace(
            display_name='Sam Sender',
            email_address='sam@example.com',
            connected_by=None,
        )
        _, body_a = render_email_content(
            subject='',
            body_html='{sender_name}',
            lead=lead,
            mailbox=first,
        )
        _, body_b = render_email_content(
            subject='',
            body_html='{sender_name}',
            lead=lead,
            mailbox=second,
        )
        self.assertEqual(body_a, 'Priya Sender')
        self.assertEqual(body_b, 'Sam Sender')

    def test_blank_mailbox_name_does_not_fall_back_to_assignee(self):
        mailbox = SimpleNamespace(
            display_name='',
            email_address='shared@example.com',
            connected_by=None,
        )
        _, body = render_email_content(
            subject='',
            body_html='[{sender_name}]',
            lead=_lead(),
            mailbox=mailbox,
        )
        self.assertEqual(body, '[]')

    def test_sender_email_uses_smtp_from_address(self):
        mailbox = SimpleNamespace(
            display_name='Priya Sender',
            email_address='',
            config={'from_email': 'priya@company.com'},
            connected_by=SimpleNamespace(name='Priya', email='login@example.com'),
        )
        self.assertEqual(mailbox_sender_email(mailbox), 'priya@company.com')
        _, body = render_email_content(
            subject='',
            body_html='<p>{sender_email}</p>',
            lead=_lead(),
            mailbox=mailbox,
        )
        self.assertEqual(body, '<p>priya@company.com</p>')

    def test_sender_email_replaces_html_encoded_braces(self):
        mailbox = SimpleNamespace(
            display_name='Priya Sender',
            email_address='priya@example.com',
            config={},
            connected_by=None,
        )
        _, body = render_email_content(
            subject='{sender_email}',
            body_html='<p>&#123;sender_email&#125;</p>',
            lead=_lead(),
            mailbox=mailbox,
        )
        self.assertEqual(body, '<p>priya@example.com</p>')

    def test_blank_mailbox_email_does_not_fall_back_to_assignee(self):
        mailbox = SimpleNamespace(
            display_name='Shared',
            email_address='',
            config={},
            connected_by=None,
        )
        _, body = render_email_content(
            subject='',
            body_html='[{sender_email}]',
            lead=_lead(),
            mailbox=mailbox,
        )
        self.assertEqual(body, '[]')

    def test_without_mailbox_uses_assignee_email(self):
        _, body = render_email_content(
            subject='',
            body_html='{sender_email}',
            lead=_lead(),
        )
        self.assertEqual(body, 'alex@example.com')


class RenderLeadNameTests(SimpleTestCase):
    def _render(self, lead):
        _, body = render_email_content(
            subject='',
            body_html='{lead_first_name}|{lead_last_name}|{lead_name}',
            lead=lead,
        )
        return body

    def test_uses_split_name_fields(self):
        lead = _lead()
        lead.first_name = 'Jordan'
        lead.last_name = 'Van Lead'
        self.assertEqual(self._render(lead), 'Jordan|Van Lead|Jordan Lead')

    def test_derives_from_display_name_when_fields_blank(self):
        lead = _lead()
        lead.display_name = 'Mary Ann Smith'
        self.assertEqual(self._render(lead), 'Mary|Ann Smith|Mary Ann Smith')

    def test_email_only_lead_leaves_names_blank(self):
        lead = _lead()
        lead.display_name = ''
        self.assertEqual(self._render(lead), '||jordan@example.com')
