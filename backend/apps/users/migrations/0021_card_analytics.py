"""
Add card-analytics tables: BusinessCardView, BusinessCardContactDownload,
BusinessCardLinkTap. These extend BusinessCardScan to cover the rest of the
public-card engagement funnel (views, contact saves, and per-link taps) that
powers the workspace Insights dashboard.
"""

import uuid

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("users", "0020_alter_businesscardtemplate_sample_badge_logo_url_and_more"),
    ]

    operations = [
        migrations.CreateModel(
            name="BusinessCardView",
            fields=[
                (
                    "id",
                    models.UUIDField(
                        default=uuid.uuid4,
                        editable=False,
                        primary_key=True,
                        serialize=False,
                    ),
                ),
                ("visitor_id", models.CharField(max_length=255)),
                (
                    "source",
                    models.CharField(
                        choices=[
                            ("share_link", "Share link"),
                            ("qr_code", "QR code"),
                            ("accessory", "Popl accessory"),
                            ("direct", "Direct"),
                            ("unknown", "Unknown"),
                        ],
                        default="unknown",
                        max_length=20,
                    ),
                ),
                (
                    "ip_address",
                    models.GenericIPAddressField(blank=True, null=True),
                ),
                ("user_agent", models.TextField(blank=True, null=True)),
                ("referrer", models.TextField(blank=True, null=True)),
                ("viewed_at", models.DateTimeField(auto_now_add=True)),
                (
                    "business_card",
                    models.ForeignKey(
                        on_delete=models.deletion.CASCADE,
                        related_name="views",
                        to="users.businesscard",
                    ),
                ),
            ],
            options={
                "db_table": "business_card_views",
                "ordering": ["-viewed_at"],
            },
        ),
        migrations.AddIndex(
            model_name="businesscardview",
            index=models.Index(
                fields=["business_card", "viewed_at"],
                name="bc_views_card_viewed_idx",
            ),
        ),
        migrations.AddIndex(
            model_name="businesscardview",
            index=models.Index(
                fields=["viewed_at"],
                name="bc_views_viewed_at_idx",
            ),
        ),
        migrations.CreateModel(
            name="BusinessCardContactDownload",
            fields=[
                (
                    "id",
                    models.UUIDField(
                        default=uuid.uuid4,
                        editable=False,
                        primary_key=True,
                        serialize=False,
                    ),
                ),
                ("visitor_id", models.CharField(max_length=255)),
                (
                    "ip_address",
                    models.GenericIPAddressField(blank=True, null=True),
                ),
                ("user_agent", models.TextField(blank=True, null=True)),
                ("downloaded_at", models.DateTimeField(auto_now_add=True)),
                (
                    "business_card",
                    models.ForeignKey(
                        on_delete=models.deletion.CASCADE,
                        related_name="contact_downloads",
                        to="users.businesscard",
                    ),
                ),
            ],
            options={
                "db_table": "business_card_contact_downloads",
                "ordering": ["-downloaded_at"],
            },
        ),
        migrations.AddIndex(
            model_name="businesscardcontactdownload",
            index=models.Index(
                fields=["business_card", "downloaded_at"],
                name="bc_dl_card_dl_idx",
            ),
        ),
        migrations.AddIndex(
            model_name="businesscardcontactdownload",
            index=models.Index(
                fields=["downloaded_at"],
                name="bc_dl_dl_at_idx",
            ),
        ),
        migrations.CreateModel(
            name="BusinessCardLinkTap",
            fields=[
                (
                    "id",
                    models.UUIDField(
                        default=uuid.uuid4,
                        editable=False,
                        primary_key=True,
                        serialize=False,
                    ),
                ),
                ("visitor_id", models.CharField(max_length=255)),
                ("link_url", models.TextField(blank=True, default="")),
                (
                    "link_label",
                    models.CharField(blank=True, default="", max_length=255),
                ),
                (
                    "link_type",
                    models.CharField(
                        choices=[
                            ("url", "URL"),
                            ("email", "Email"),
                            ("phone", "Phone"),
                            ("social", "Social"),
                            ("address", "Address"),
                            ("custom", "Custom"),
                        ],
                        default="url",
                        max_length=20,
                    ),
                ),
                (
                    "ip_address",
                    models.GenericIPAddressField(blank=True, null=True),
                ),
                ("user_agent", models.TextField(blank=True, null=True)),
                ("tapped_at", models.DateTimeField(auto_now_add=True)),
                (
                    "business_card",
                    models.ForeignKey(
                        on_delete=models.deletion.CASCADE,
                        related_name="link_taps",
                        to="users.businesscard",
                    ),
                ),
            ],
            options={
                "db_table": "business_card_link_taps",
                "ordering": ["-tapped_at"],
            },
        ),
        migrations.AddIndex(
            model_name="businesscardlinktap",
            index=models.Index(
                fields=["business_card", "tapped_at"],
                name="bc_taps_card_tap_idx",
            ),
        ),
        migrations.AddIndex(
            model_name="businesscardlinktap",
            index=models.Index(
                fields=["tapped_at"],
                name="bc_taps_tap_at_idx",
            ),
        ),
        migrations.AddIndex(
            model_name="businesscardlinktap",
            index=models.Index(
                fields=["link_type"],
                name="bc_taps_type_idx",
            ),
        ),
    ]
