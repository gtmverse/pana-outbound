# Optional public URL slug: /bc/{slug}

import django.core.validators
from django.db import migrations, models
from django.db.models import Q


class Migration(migrations.Migration):

    dependencies = [
        ("users", "0017_businesscardtemplate_vb_image_badge_logo"),
    ]

    operations = [
        migrations.AddField(
            model_name="businesscard",
            name="public_slug",
            field=models.SlugField(
                blank=True,
                db_index=True,
                help_text="Optional. Public URL slug — https://your-app/bc/your-slug",
                max_length=80,
                null=True,
                validators=[
                    django.core.validators.RegexValidator(
                        "^[a-z0-9]+(?:-[a-z0-9]+)*\\Z",
                        "Use lowercase letters, numbers, and single hyphens between words.",
                    )
                ],
            ),
        ),
        migrations.AddConstraint(
            model_name="businesscard",
            constraint=models.UniqueConstraint(
                condition=Q(public_slug__isnull=False) & ~Q(public_slug=""),
                fields=("public_slug",),
                name="unique_business_card_public_slug_when_set",
            ),
        ),
    ]
