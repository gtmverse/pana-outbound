# Generated - expense module revamp: add name, make expense_date and category optional

from django.db import migrations, models
import django.db.models.deletion


def backfill_expense_name(apps, schema_editor):
    Expense = apps.get_model('expenses', 'Expense')
    for e in Expense.objects.filter(name=''):
        e.name = (e.description or '')[:255]
        e.save(update_fields=['name'])


class Migration(migrations.Migration):

    dependencies = [
        ('expenses', '0005_add_expense_reimbursement'),
    ]

    operations = [
        migrations.AddField(
            model_name='expense',
            name='name',
            field=models.CharField(blank=True, default='', max_length=255),
        ),
        migrations.RunPython(backfill_expense_name, migrations.RunPython.noop),
        migrations.AlterField(
            model_name='expense',
            name='name',
            field=models.CharField(max_length=255),
        ),
        migrations.AlterField(
            model_name='expense',
            name='expense_date',
            field=models.DateField(blank=True, help_text='Date of expense', null=True),
        ),
        migrations.AlterField(
            model_name='expense',
            name='category',
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.PROTECT,
                related_name='expenses',
                to='expenses.expensecategory',
            ),
        ),
    ]
