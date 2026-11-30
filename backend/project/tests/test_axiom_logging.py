"""SafeAxiomHandler must never break the app."""

import logging
from unittest.mock import MagicMock, patch

from django.test import SimpleTestCase

from project.axiom_logging import SafeAxiomHandler, resolve_service_name


class ResolveServiceNameTests(SimpleTestCase):
    def test_prefers_axiom_service(self):
        with patch.dict(
            'os.environ',
            {
                'AXIOM_SERVICE': 'api',
                'RAILWAY_SERVICE_NAME': 'Celery-worker',
            },
            clear=False,
        ):
            self.assertEqual(resolve_service_name(), 'api')

    def test_falls_back_to_unknown(self):
        env = {
            'AXIOM_SERVICE': '',
            'RAILWAY_SERVICE_NAME': '',
            'RENDER_SERVICE_NAME': '',
        }
        with patch.dict('os.environ', env, clear=False):
            self.assertEqual(resolve_service_name(), 'unknown')


class SafeAxiomHandlerTests(SimpleTestCase):
    def test_missing_config_is_noop(self):
        with patch.dict(
            'os.environ',
            {'AXIOM_TOKEN': '', 'AXIOM_DATASET': ''},
            clear=False,
        ):
            handler = SafeAxiomHandler()
            handler.emit(
                logging.LogRecord(
                    name='test',
                    level=logging.INFO,
                    pathname=__file__,
                    lineno=1,
                    msg='hello',
                    args=(),
                    exc_info=None,
                )
            )
            handler.close()
        self.assertIsNone(handler._handler)

    def test_inner_emit_failure_is_swallowed(self):
        handler = SafeAxiomHandler()
        boom = MagicMock()
        boom.emit.side_effect = RuntimeError('axiom down')
        handler._handler = boom
        record = logging.LogRecord(
            name='test',
            level=logging.ERROR,
            pathname=__file__,
            lineno=1,
            msg='failed',
            args=(),
            exc_info=None,
        )
        handler.emit(record)
        boom.emit.assert_called_once()

    def test_logger_info_still_works_when_axiom_raises(self):
        logger = logging.getLogger('project.tests.axiom_safe')
        logger.handlers.clear()
        logger.propagate = False
        handler = SafeAxiomHandler()
        boom = MagicMock()
        boom.emit.side_effect = RuntimeError('axiom down')
        handler._handler = boom
        logger.addHandler(handler)
        try:
            logger.info('app must keep working')
        finally:
            logger.removeHandler(handler)
            handler.close()
