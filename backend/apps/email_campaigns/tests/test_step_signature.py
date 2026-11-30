"""A sequence email's chosen signature sits after the body, above the unsubscribe footer."""

from django.test import SimpleTestCase

from apps.email_campaigns.services.unsubscribe import (
    append_signature,
    append_unsubscribe_footer,
)

SIGNATURE = '<table><tr><td>Priya Sender</td></tr></table>'


class AppendSignatureTests(SimpleTestCase):
    def test_no_signature_leaves_body_unchanged(self):
        self.assertEqual(append_signature('<p>Hi</p>', ''), '<p>Hi</p>')
        self.assertEqual(append_signature('<p>Hi</p>', None), '<p>Hi</p>')
        self.assertEqual(append_signature('<p>Hi</p>', '   '), '<p>Hi</p>')

    def test_signature_follows_body(self):
        html = append_signature('<p>Hi</p>', SIGNATURE)
        self.assertTrue(html.startswith('<p>Hi</p>'))
        self.assertIn(SIGNATURE, html)

    def test_signature_goes_inside_body_tag(self):
        html = append_signature('<html><body><p>Hi</p></body></html>', SIGNATURE)
        self.assertLess(html.index(SIGNATURE), html.index('</body>'))

    def test_signature_sits_above_unsubscribe_footer(self):
        html = append_unsubscribe_footer(
            append_signature('<p>Hi</p>', SIGNATURE),
            'https://example.com/u/abc',
        )
        self.assertLess(html.index(SIGNATURE), html.index('Unsubscribe'))
