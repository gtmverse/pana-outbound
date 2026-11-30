import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("events", "0003_event_status_active_completed"),
        ("workspaces", "0020_rename_workspace_p_hostnam_6a0f0d_idx_workspace_p_hostnam_860808_idx_and_more"),
        ("pre_event_signals", "0003_preeventsignalconfig_raw_payload"),
    ]

    operations = [
        migrations.AddField(
            model_name="preeventsignalconfig",
            name="auto_dismiss_below_icp",
            field=models.IntegerField(
                blank=True,
                help_text="Auto-dismiss signals with ICP score below this threshold",
                null=True,
            ),
        ),
        migrations.AddField(
            model_name="socialsignal",
            name="icp_match_status",
            field=models.CharField(
                choices=[
                    ("strong", "Strong ICP match"),
                    ("partial", "Partial match"),
                    ("weak", "Weak match"),
                    ("unknown", "Not evaluated"),
                ],
                default="unknown",
                max_length=20,
            ),
        ),
        migrations.AddField(
            model_name="socialsignal",
            name="icp_score",
            field=models.IntegerField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="socialsignal",
            name="icp_score_breakdown",
            field=models.JSONField(blank=True, default=dict),
        ),
        migrations.CreateModel(
            name="SignalAccuracyReport",
            fields=[
                (
                    "id",
                    models.BigAutoField(
                        auto_created=True,
                        primary_key=True,
                        serialize=False,
                        verbose_name="ID",
                    ),
                ),
                ("generated_at", models.DateTimeField(auto_now_add=True)),
                ("total_approved", models.IntegerField(default=0)),
                ("total_matched_attendees", models.IntegerField(default=0)),
                ("overall_accuracy_pct", models.FloatField(null=True)),
                ("accuracy_by_type", models.JSONField(blank=True, default=dict)),
                ("accuracy_by_platform", models.JSONField(blank=True, default=dict)),
                ("accuracy_by_score_band", models.JSONField(blank=True, default=dict)),
                ("matched_lead_ids", models.JSONField(blank=True, default=list)),
                ("unmatched_signal_ids", models.JSONField(blank=True, default=list)),
                (
                    "event",
                    models.OneToOneField(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="signal_accuracy_report",
                        to="events.event",
                    ),
                ),
                (
                    "workspace",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="signal_accuracy_reports",
                        to="workspaces.workspace",
                    ),
                ),
            ],
            options={
                "db_table": "signal_accuracy_reports",
                "indexes": [
                    models.Index(
                        fields=["workspace", "generated_at"],
                        name="signal_accu_workspa_8a1f2d_idx",
                    )
                ],
            },
        ),
    ]
