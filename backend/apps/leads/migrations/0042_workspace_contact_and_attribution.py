# Contacts lifecycle + event-lead attribution

import django.db.models.deletion
import uuid
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
        ("workspaces", "0022_workspace_deletion_scheduled"),
        ("leads", "0041_lead_capture_activation"),
    ]

    operations = [
        migrations.CreateModel(
            name="WorkspaceContact",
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
                    "contact_origin",
                    models.CharField(
                        choices=[
                            ("pana", "Pana"),
                            ("hubspot", "HubSpot"),
                            ("salesforce", "Salesforce"),
                            ("pipedrive", "Pipedrive"),
                            ("zoho", "Zoho CRM"),
                            ("csv", "CSV Import"),
                            ("api", "API"),
                            ("manual", "Manual"),
                        ],
                        default="pana",
                        help_text="Where the contact was first created. Set once; never overwrite.",
                        max_length=32,
                    ),
                ),
                (
                    "acquisition_source",
                    models.CharField(
                        blank=True,
                        choices=[
                            ("crm_sync", "CRM Sync"),
                            ("csv_import", "CSV Import"),
                            ("api", "API"),
                            ("manual", "Manual"),
                            ("event_capture", "Event Capture"),
                            ("form", "Form"),
                            ("pre_event_signal", "Pre-Event Signal"),
                            ("demo_booking", "Demo Booking"),
                        ],
                        default="",
                        help_text="How the contact was acquired in Pana. Set once; never overwrite.",
                        max_length=32,
                    ),
                ),
                (
                    "pana_lifecycle_stage",
                    models.CharField(
                        choices=[
                            ("contact", "Contact"),
                            ("lead", "Lead"),
                            ("demo_booked", "Demo Booked"),
                            ("pipeline", "Pipeline"),
                            ("customer", "Customer"),
                        ],
                        db_index=True,
                        default="contact",
                        max_length=32,
                    ),
                ),
                (
                    "crm_lifecycle_stage",
                    models.CharField(
                        blank=True,
                        default="",
                        help_text="Mirrored CRM lifecycle (HubSpot/SF/etc). CRM-owned.",
                        max_length=64,
                    ),
                ),
                (
                    "lifecycle_updated_source",
                    models.CharField(
                        blank=True,
                        choices=[
                            ("system", "System"),
                            ("manual", "Manual"),
                            ("crm", "CRM"),
                            ("event", "Event"),
                            ("demo", "Demo"),
                        ],
                        default="",
                        max_length=16,
                    ),
                ),
                ("lifecycle_updated_at", models.DateTimeField(blank=True, null=True)),
                ("demo_booked_date", models.DateTimeField(blank=True, null=True)),
                (
                    "demo_attended_date",
                    models.DateTimeField(
                        blank=True,
                        help_text="Optional property; not a lifecycle stage.",
                        null=True,
                    ),
                ),
                ("deal_created_date", models.DateTimeField(blank=True, null=True)),
                ("closed_won_date", models.DateTimeField(blank=True, null=True)),
                (
                    "pipeline_value",
                    models.DecimalField(
                        blank=True, decimal_places=2, max_digits=15, null=True
                    ),
                ),
                (
                    "closed_revenue",
                    models.DecimalField(
                        blank=True, decimal_places=2, max_digits=15, null=True
                    ),
                ),
                ("deal_stage", models.CharField(blank=True, default="", max_length=100)),
                (
                    "deal_outcome",
                    models.CharField(
                        blank=True,
                        choices=[
                            ("", "—"),
                            ("open", "Open"),
                            ("won", "Won"),
                            ("lost", "Lost"),
                        ],
                        default="",
                        max_length=16,
                    ),
                ),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                (
                    "owner",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name="owned_contacts",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
                (
                    "person",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="workspace_contacts",
                        to="leads.person",
                    ),
                ),
                (
                    "workspace",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="contacts",
                        to="workspaces.workspace",
                    ),
                ),
            ],
            options={
                "db_table": "workspace_contacts",
                "ordering": ["-updated_at"],
            },
        ),
        migrations.AddField(
            model_name="lead",
            name="event_lead_source",
            field=models.CharField(blank=True, default="", max_length=40),
        ),
        migrations.AddField(
            model_name="lead",
            name="first_activity_source",
            field=models.CharField(blank=True, default="", max_length=255),
        ),
        migrations.AddField(
            model_name="lead",
            name="first_campaign",
            field=models.CharField(blank=True, default="", max_length=255),
        ),
        migrations.AddField(
            model_name="lead",
            name="first_capture_method",
            field=models.CharField(blank=True, default="", max_length=40),
        ),
        migrations.AddField(
            model_name="lead",
            name="first_event_phase",
            field=models.CharField(blank=True, default="", max_length=20),
        ),
        migrations.AddField(
            model_name="lead",
            name="first_source_channel",
            field=models.CharField(blank=True, default="", max_length=40),
        ),
        migrations.AddField(
            model_name="lead",
            name="first_source_medium",
            field=models.CharField(blank=True, default="", max_length=100),
        ),
        migrations.AddField(
            model_name="lead",
            name="first_source_platform",
            field=models.CharField(blank=True, default="", max_length=100),
        ),
        migrations.AddField(
            model_name="lead",
            name="first_touch_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="lead",
            name="landing_page_url",
            field=models.URLField(blank=True, default="", max_length=1000),
        ),
        migrations.AddField(
            model_name="lead",
            name="latest_activity_source",
            field=models.CharField(blank=True, default="", max_length=255),
        ),
        migrations.AddField(
            model_name="lead",
            name="latest_campaign",
            field=models.CharField(blank=True, default="", max_length=255),
        ),
        migrations.AddField(
            model_name="lead",
            name="latest_capture_method",
            field=models.CharField(blank=True, default="", max_length=40),
        ),
        migrations.AddField(
            model_name="lead",
            name="latest_event_phase",
            field=models.CharField(blank=True, default="", max_length=20),
        ),
        migrations.AddField(
            model_name="lead",
            name="latest_event_source",
            field=models.CharField(blank=True, default="", max_length=40),
        ),
        migrations.AddField(
            model_name="lead",
            name="latest_source_channel",
            field=models.CharField(blank=True, default="", max_length=40),
        ),
        migrations.AddField(
            model_name="lead",
            name="latest_source_medium",
            field=models.CharField(blank=True, default="", max_length=100),
        ),
        migrations.AddField(
            model_name="lead",
            name="latest_source_platform",
            field=models.CharField(blank=True, default="", max_length=100),
        ),
        migrations.AddField(
            model_name="lead",
            name="latest_touch_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="lead",
            name="referrer_url",
            field=models.URLField(blank=True, default="", max_length=1000),
        ),
        migrations.AddField(
            model_name="lead",
            name="utm_campaign",
            field=models.CharField(blank=True, default="", max_length=255),
        ),
        migrations.AddField(
            model_name="lead",
            name="utm_content",
            field=models.CharField(blank=True, default="", max_length=255),
        ),
        migrations.AddField(
            model_name="lead",
            name="utm_medium",
            field=models.CharField(blank=True, default="", max_length=255),
        ),
        migrations.AddField(
            model_name="lead",
            name="utm_source",
            field=models.CharField(blank=True, default="", max_length=255),
        ),
        migrations.AddField(
            model_name="lead",
            name="utm_term",
            field=models.CharField(blank=True, default="", max_length=255),
        ),
        migrations.AddIndex(
            model_name="workspacecontact",
            index=models.Index(
                fields=["workspace", "pana_lifecycle_stage"],
                name="workspace_c_workspa_a1b2c3_idx",
            ),
        ),
        migrations.AddIndex(
            model_name="workspacecontact",
            index=models.Index(
                fields=["workspace", "updated_at"],
                name="workspace_c_workspa_d4e5f6_idx",
            ),
        ),
        migrations.AddConstraint(
            model_name="workspacecontact",
            constraint=models.UniqueConstraint(
                fields=("workspace", "person"),
                name="unique_workspace_contact_per_person",
            ),
        ),
    ]
