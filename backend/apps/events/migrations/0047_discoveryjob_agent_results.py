from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [
        ("events", "0046_discoveryjob_provider_cost"),
    ]

    operations = [
        migrations.AddField(
            model_name="discoveryjob",
            name="agent_expected",
            field=models.BooleanField(default=False),
        ),
        migrations.AddField(
            model_name="discoveryjob",
            name="agent_status",
            field=models.CharField(
                blank=True,
                choices=[
                    ("", "None"),
                    ("pending", "Pending"),
                    ("done", "Done"),
                    ("timed_out", "Timed out"),
                    ("failed", "Failed"),
                ],
                db_index=True,
                default="",
                max_length=16,
            ),
        ),
        migrations.AddField(
            model_name="discoveryjob",
            name="agent_requested_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="discoveryjob",
            name="agent_finished_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="discoveryjob",
            name="agent_result_ids",
            field=models.JSONField(blank=True, default=list),
        ),
        migrations.AddField(
            model_name="discoveryjob",
            name="known_urls",
            field=models.JSONField(blank=True, default=list),
        ),
        migrations.AddField(
            model_name="discoveryjob",
            name="agent_source_job",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="agent_followers",
                to="events.discoveryjob",
            ),
        ),
        migrations.AddField(
            model_name="discoveryjob",
            name="agent_last_polled_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="discoveryjob",
            name="agent_notified_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
    ]
