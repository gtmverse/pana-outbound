"""Tests for React Email render bridge."""
import json
from pathlib import Path
from unittest.mock import MagicMock, patch

from django.test import SimpleTestCase, override_settings

from common.email_renderer import (
    EmailRenderError,
    _render_command,
    frontend_dir,
    render_platform_email,
)


@override_settings(
    APP_DOMAIN='https://app.test',
    FRONTEND_DIR='/wrong/frontend',
    BASE_DIR='/app',
)
class EmailRendererFrontendDirTests(SimpleTestCase):
    def test_frontend_dir_falls_back_to_bundled_copy(self):
        def is_file(self):
            return str(self).endswith('render-email.ts') and str(self).startswith('/app/frontend/')

        with patch.object(Path, 'is_file', is_file):
            resolved = frontend_dir()

        self.assertEqual(resolved, Path('/app/frontend'))


@override_settings(
    APP_DOMAIN='https://app.test',
    FRONTEND_DIR='',
)
class EmailRendererCommandTests(SimpleTestCase):
    def test_prefers_bundle_when_present(self):
        fe_dir = Path('/app/frontend')

        def is_file(self):
            path = str(self)
            return path.endswith('render-email.bundle.cjs') or path.endswith('render-email.ts')

        with patch.object(Path, 'is_file', is_file):
            cmd = _render_command(fe_dir, 'welcome', '{}')

        # node is resolved to its full path when it's on PATH (e.g. /usr/local/bin/node).
        self.assertEqual(Path(cmd[0]).name, 'node')
        self.assertTrue(cmd[1].endswith('render-email.bundle.cjs'))

    def test_falls_back_to_tsx_without_bundle(self):
        fe_dir = Path('/app/frontend')

        def is_file(self):
            return str(self).endswith('render-email.ts')

        with patch.object(Path, 'is_file', is_file):
            cmd = _render_command(fe_dir, 'welcome', '{}')

        self.assertIn('tsx', cmd)
        self.assertIn('scripts/render-email.ts', cmd)


@override_settings(
    APP_DOMAIN='https://app.test',
    FRONTEND_DIR='',
)
class EmailRendererTests(SimpleTestCase):
    @patch('common.email_renderer.subprocess.run')
    def test_render_parses_json_output(self, mock_run):
        mock_run.return_value = MagicMock(
            returncode=0,
            stdout=json.dumps({
                'html': '<p>Hi</p>',
                'text': 'Hi',
                'subject': 'Hello',
            }),
            stderr='',
        )

        result = render_platform_email('welcome', {'name': 'Alex'})

        self.assertEqual(result['html'], '<p>Hi</p>')
        self.assertEqual(result['subject'], 'Hello')
        mock_run.assert_called_once()
        cmd = mock_run.call_args.args[0]
        self.assertIn('welcome', cmd)
        kwargs = mock_run.call_args.kwargs
        self.assertEqual(kwargs['encoding'], 'utf-8')
        self.assertEqual(kwargs['errors'], 'replace')
        env = kwargs['env']
        self.assertEqual(env['NEXT_PUBLIC_APP_URL'], 'https://app.test')
        self.assertEqual(env['PYTHONIOENCODING'], 'utf-8')

    @patch('common.email_renderer.subprocess.run')
    def test_render_raises_on_failure(self, mock_run):
        mock_run.return_value = MagicMock(
            returncode=1,
            stdout='',
            stderr=json.dumps({'error': 'Unknown template'}),
        )

        with self.assertRaises(EmailRenderError):
            render_platform_email('missing', {})
