import uuid

import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("users", "0034_individual_expense_line_item_qty"),
        ("leads", "0001_initial"),
        ("workspaces", "0001_initial"),
    ]

    operations = [
        migrations.CreateModel(
            name="IndividualFollowUp",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("next_follow_up_at", models.DateTimeField()),
                (
                    "status",
                    models.CharField(
                        choices=[
                            ("not_started", "Not started"),
                            ("follow_up", "Follow up"),
                            ("meeting", "Meeting"),
                            ("not_interested", "Not interested"),
                            ("completed", "Completed"),
                        ],
                        default="not_started",
                        max_length=20,
                    ),
                ),
                ("notes", models.TextField(blank=True)),
                ("completed_at", models.DateTimeField(blank=True, null=True)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                (
                    "contact",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="individual_follow_ups",
                        to="leads.lead",
                    ),
                ),
                (
                    "owner",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="individual_follow_ups",
                        to="users.user",
                    ),
                ),
                (
                    "workspace",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="individual_follow_ups",
                        to="workspaces.workspace",
                    ),
                ),
            ],
            options={
                "db_table": "individual_follow_ups",
                "ordering": ["next_follow_up_at", "id"],
            },
        ),
        migrations.AddIndex(
            model_name="individualfollowup",
            index=models.Index(fields=["workspace", "owner", "next_follow_up_at"], name="individual_fu_owner_when_idx"),
        ),
        migrations.AddConstraint(
            model_name="individualfollowup",
            constraint=models.UniqueConstraint(fields=("owner", "contact"), name="individual_fu_owner_contact_uniq"),
        ),
    ]
