from django.db import migrations, models
from django.db.models import Q


class Migration(migrations.Migration):

    dependencies = [
        ("users", "0036_individual_follow_up_statuses"),
    ]

    operations = [
        migrations.AddField(
            model_name="businesscard",
            name="is_default",
            field=models.BooleanField(default=False),
        ),
        migrations.AddConstraint(
            model_name="businesscard",
            constraint=models.UniqueConstraint(
                condition=Q(is_default=True),
                fields=("user", "workspace"),
                name="unique_default_business_card_per_user_workspace",
            ),
        ),
    ]
