"""Drop the (sequence, step_order) unique constraint left on older databases.

0001_initial was edited in place to remove `unique_together = ('sequence',
'step_order')`, so databases migrated before that edit still enforce it while
fresh ones do not. The builder renumbers steps one row at a time and keeps
removed steps that have send history, so on those older databases saving a
reordered campaign failed with an IntegrityError.
"""

from django.db import migrations

TABLE = 'linkedin_sequence_steps'


def drop_step_order_unique(apps, schema_editor):
    connection = schema_editor.connection
    quote = schema_editor.quote_name
    with connection.cursor() as cursor:
        if TABLE not in connection.introspection.table_names(cursor):
            return
        constraints = connection.introspection.get_constraints(cursor, TABLE)

    for name, info in constraints.items():
        if not info.get('unique') or info.get('primary_key'):
            continue
        if sorted(info.get('columns') or []) != ['sequence_id', 'step_order']:
            continue
        # unique_together is a table constraint on Postgres; a bare unique index
        # (and every unique on SQLite) is dropped as an index.
        if connection.vendor == 'postgresql' and not info.get('index'):
            schema_editor.execute(
                f'ALTER TABLE {quote(TABLE)} DROP CONSTRAINT IF EXISTS {quote(name)}'
            )
        else:
            schema_editor.execute(f'DROP INDEX IF EXISTS {quote(name)}')


class Migration(migrations.Migration):

    dependencies = [
        ('linkedin_campaigns', '0027_linkedinsequenceenrollment_inbox_handled_at'),
    ]

    operations = [
        migrations.RunPython(drop_step_order_unique, migrations.RunPython.noop),
    ]
