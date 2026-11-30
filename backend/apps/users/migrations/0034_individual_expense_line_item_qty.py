from decimal import Decimal

from django.db import migrations, models


def copy_amount_into_unit_price(apps, schema_editor):
    LineItem = apps.get_model("users", "IndividualExpenseLineItem")
    for item in LineItem.objects.all().iterator():
        if item.unit_price == 0 and item.amount:
            item.unit_price = item.amount
            item.quantity = Decimal("1.00")
            item.save(update_fields=["unit_price", "quantity"])


class Migration(migrations.Migration):

    dependencies = [
        ("users", "0033_individual_expense"),
    ]

    operations = [
        migrations.AddField(
            model_name="individualexpenselineitem",
            name="quantity",
            field=models.DecimalField(decimal_places=2, default=1, max_digits=10),
        ),
        migrations.AddField(
            model_name="individualexpenselineitem",
            name="unit_price",
            field=models.DecimalField(decimal_places=2, default=0, max_digits=12),
        ),
        migrations.RunPython(copy_amount_into_unit_price, migrations.RunPython.noop),
    ]
