import uuid

from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


def seed_all_workspaces(apps, schema_editor):
    Workspace = apps.get_model("workspaces", "Workspace")
    LeadStatus = apps.get_model("leads", "LeadStatus")
    defaults = [
        {"name": "New", "slug": "new", "color": "#3B82F6", "order": 0, "is_default": True},
        {"name": "Qualified", "slug": "qualified", "color": "#10B981", "order": 1},
        {"name": "Contacted", "slug": "contacted", "color": "#F59E0B", "order": 2},
        {"name": "Converted", "slug": "converted", "color": "#8B5CF6", "order": 3},
        {"name": "Rejected", "slug": "rejected", "color": "#EF4444", "order": 4},
    ]
    for workspace in Workspace.objects.all().iterator():
        if LeadStatus.objects.filter(workspace_id=workspace.id).exists():
            continue
        LeadStatus.objects.bulk_create(
            [
                LeadStatus(
                    id=uuid.uuid4(),
                    workspace_id=workspace.id,
                    name=item["name"],
                    slug=item["slug"],
                    color=item["color"],
                    order=item["order"],
                    is_default=item.get("is_default", False),
                    is_system=True,
                    is_active=True,
                )
                for item in defaults
            ]
        )


class Migration(migrations.Migration):

    dependencies = [
        ("leads", "0015_alter_lead_source_add_form"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
        ("workspaces", "0014_workspace_subdomain_slug"),
    ]

    operations = [
        migrations.CreateModel(
            name="LeadStatus",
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
                ("name", models.CharField(max_length=100)),
                ("slug", models.SlugField(max_length=50)),
                ("color", models.CharField(default="#3B82F6", max_length=50)),
                ("order", models.IntegerField(default=0)),
                ("is_default", models.BooleanField(default=False)),
                ("is_active", models.BooleanField(default=True)),
                ("is_system", models.BooleanField(default=False)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                (
                    "created_by",
                    models.ForeignKey(
                        blank=True,
                        null=True,
                        on_delete=django.db.models.deletion.SET_NULL,
                        related_name="created_lead_statuses",
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
                (
                    "workspace",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="lead_statuses",
                        to="workspaces.workspace",
                    ),
                ),
            ],
            options={
                "db_table": "lead_statuses",
                "ordering": ["order", "name"],
                "unique_together": {("workspace", "slug")},
            },
        ),
        migrations.AddConstraint(
            model_name="leadstatus",
            constraint=models.UniqueConstraint(
                condition=models.Q(("is_default", True)),
                fields=("workspace",),
                name="unique_default_lead_status_per_workspace",
            ),
        ),
        migrations.RunPython(seed_all_workspaces, migrations.RunPython.noop),
    ]
