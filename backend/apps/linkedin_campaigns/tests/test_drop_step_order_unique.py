"""0028 drops the (sequence, step_order) unique left on databases migrated before
0001_initial was edited, and is a no-op where it never existed."""

from importlib import import_module

from django.db import connection
from django.test import TransactionTestCase

migration = import_module(
    'apps.linkedin_campaigns.migrations.0028_drop_stale_step_order_unique'
)


def _step_order_uniques():
    with connection.cursor() as cursor:
        constraints = connection.introspection.get_constraints(cursor, migration.TABLE)
    return [
        name for name, info in constraints.items()
        if info.get('unique') and sorted(info.get('columns') or []) == ['sequence_id', 'step_order']
    ]


class DropStepOrderUniqueTests(TransactionTestCase):
    def _run(self):
        with connection.schema_editor() as editor:
            migration.drop_step_order_unique(None, editor)

    def test_drops_the_stale_unique(self):
        with connection.schema_editor() as editor:
            editor.execute(
                'CREATE UNIQUE INDEX legacy_step_order_uniq '
                f'ON {migration.TABLE} (sequence_id, step_order)'
            )
        self.assertEqual(_step_order_uniques(), ['legacy_step_order_uniq'])

        self._run()

        self.assertEqual(_step_order_uniques(), [])

    def test_is_a_no_op_without_it(self):
        self._run()
        self.assertEqual(_step_order_uniques(), [])
