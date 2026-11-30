import uuid

import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    initial = True

    dependencies = [
        ("events", "0013_event_default_expense_currency"),
        ("leads", "0022_rename_leads_workspa_captur_idx_leads_workspa_29320e_idx_and_more"),
        ("workspaces", "0001_initial"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name="PreEventSignalConfig",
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
                ("is_active", models.BooleanField(default=False)),
                ("hashtags", models.JSONField(blank=True, default=list)),
                ("speaker_handles", models.JSONField(blank=True, default=list)),
                ("linkedin_event_url", models.URLField(blank=True, max_length=1000, null=True)),
                ("twitter_search_terms", models.JSONField(blank=True, default=list)),
                ("last_scraped_at", models.DateTimeField(blank=True, null=True)),
                ("scrape_frequency_hours", models.IntegerField(default=24)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                (
                    "event",
                    models.OneToOneField(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="signal_config",
                        to="events.event",
                    ),
                ),
                (
                    "workspace",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="signal_configs",
                        to="workspaces.workspace",
                    ),
                ),
            ],
            options={
                "db_table": "pre_event_signal_configs",
            },
        ),
        migrations.CreateModel(
            name="SocialSignal",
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
                (
                    "platform",
                    models.CharField(
                        choices=[("linkedin", "LinkedIn"), ("twitter", "Twitter")],
                        max_length=20,
                    ),
                ),
                (
                    "signal_type",
                    models.CharField(
                        choices=[
                            ("speaker_post", "Speaker post"),
                            ("hashtag_post", "Hashtag post"),
                            ("comment", "Comment"),
                            ("like", "Like"),
                            ("repost", "Repost"),
                            ("event_page_rsvp", "Event page RSVP"),
                            ("profile_mention", "Profile mention"),
                        ],
                        max_length=30,
                    ),
                ),
                ("social_handle", models.CharField(max_length=200)),
                ("social_name", models.CharField(blank=True, max_length=200)),
                ("social_profile_url", models.URLField(blank=True, max_length=1000)),
                ("social_headline", models.CharField(blank=True, max_length=500)),
                ("avatar_url", models.URLField(blank=True, max_length=1000)),
                ("post_url", models.URLField(blank=True, max_length=1000)),
                ("post_content", models.TextField(blank=True)),
                ("signal_date", models.DateTimeField()),
                ("engagement_count", models.IntegerField(default=0)),
                ("signal_score", models.IntegerField(default=0)),
                ("score_breakdown", models.JSONField(blank=True, default=dict)),
                (
                    "review_status",
                    models.CharField(
                        choices=[
                            ("pending", "Pending"),
                            ("approved", "Approved"),
                            ("dismissed", "Dismissed"),
                        ],
                        default="pending",
                        max_length=20,
                    ),
                ),
                ("reviewed_at", models.DateTimeField(blank=True, null=True)),
                ("scraped_at", models.DateTimeField(auto_now_add=True)),
                (
                    "event",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="social_signals",
                        to="events.event",
                    ),
                ),
                (
                    "lead",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name="social_signals",
                        to="leads.lead",
                    ),
                ),
                (
                    "person",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name="social_signals",
                        to="leads.person",
                    ),
                ),
                (
                    "reviewed_by",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name="reviewed_social_signals",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
                (
                    "workspace",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="social_signals",
                        to="workspaces.workspace",
                    ),
                ),
            ],
            options={
                "db_table": "social_signals",
                "ordering": ["-signal_score", "-signal_date"],
            },
        ),
        migrations.AddIndex(
            model_name="socialsignal",
            index=models.Index(
                fields=["event", "review_status", "signal_score"],
                name="social_sign_event_i_6a8f2d_idx",
            ),
        ),
        migrations.AddIndex(
            model_name="socialsignal",
            index=models.Index(
                fields=["workspace", "scraped_at"],
                name="social_sign_workspa_91c4e1_idx",
            ),
        ),
        migrations.AlterUniqueTogether(
            name="socialsignal",
            unique_together={
                ("event", "platform", "social_handle", "signal_type", "post_url")
            },
        ),
    ]
