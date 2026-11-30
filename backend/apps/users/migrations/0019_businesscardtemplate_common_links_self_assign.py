# Generated manually for Popl-style common links + self-assign flag

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("users", "0018_businesscard_public_slug"),
    ]

    operations = [
        migrations.AddField(
            model_name="businesscardtemplate",
            name="common_social_links",
            field=models.JSONField(
                blank=True,
                default=list,
                help_text="Links applied to all member cards (merged with per-card social_links)",
            ),
        ),
        migrations.AddField(
            model_name="businesscardtemplate",
            name="members_can_self_assign",
            field=models.BooleanField(
                default=False,
                help_text="If True, non-admin members may switch their card to this template",
            ),
        ),
    ]
