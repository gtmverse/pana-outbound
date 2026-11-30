"""Split AI credits into plan (resets) vs purchased (rollover) pools."""

from decimal import Decimal

from django.db import migrations, models


def backfill_pools(apps, schema_editor):
    """
    Existing balance is treated as purchased so we do not expire legacy leftovers.
    Next period grant fills plan_balance fresh.
    """
    Balance = apps.get_model('billing', 'WorkspaceCreditBalance')
    zero = Decimal('0')
    for row in Balance.objects.all().iterator():
        total = Decimal(str(row.balance or 0))
        purchased = total if total > zero else zero
        Balance.objects.filter(pk=row.pk).update(
            plan_balance=zero,
            purchased_balance=purchased,
            plan_period_key='',
        )


class Migration(migrations.Migration):

    dependencies = [
        ('billing', '0005_merge_revenuecat_and_plan_override'),
    ]

    operations = [
        migrations.AddField(
            model_name='workspacecreditbalance',
            name='plan_balance',
            field=models.DecimalField(decimal_places=4, default=0, max_digits=14),
        ),
        migrations.AddField(
            model_name='workspacecreditbalance',
            name='purchased_balance',
            field=models.DecimalField(decimal_places=4, default=0, max_digits=14),
        ),
        migrations.AddField(
            model_name='workspacecreditbalance',
            name='plan_period_key',
            field=models.CharField(blank=True, default='', max_length=32),
        ),
        migrations.RunPython(backfill_pools, migrations.RunPython.noop),
    ]
