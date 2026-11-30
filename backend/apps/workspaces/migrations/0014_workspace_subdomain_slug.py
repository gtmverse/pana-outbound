# Generated migration for workspace subdomain support

from django.db import migrations, models
import django.db.models.deletion
import uuid


def backfill_workspace_slugs(apps, schema_editor):
    Workspace = apps.get_model("workspaces", "Workspace")
    from django.db.models import Q
    from django.utils.text import slugify

    def normalize(name):
        raw = slugify((name or "").strip())[:48].strip("-")
        if len(raw) < 3:
            raw = f"{raw or 'workspace'}-ws"[:48]
        return raw

    taken = set(
        Workspace.objects.exclude(slug__isnull=True)
        .exclude(slug="")
        .values_list("slug", flat=True)
    )

    for ws in Workspace.objects.filter(Q(slug__isnull=True) | Q(slug="")):
        base = normalize(ws.name)
        candidate = base
        n = 2
        while candidate in taken:
            suffix = f"-{n}"
            candidate = f"{base[: 48 - len(suffix)]}{suffix}"
            n += 1
        ws.slug = candidate
        ws.save(update_fields=["slug"])
        taken.add(candidate)


class Migration(migrations.Migration):

    dependencies = [
        ("workspaces", "0013_merge_workspace_chargebee_and_index_rename"),
    ]

    operations = [
        migrations.AddField(
            model_name="workspace",
            name="subdomain_enabled",
            field=models.BooleanField(
                default=True,
                help_text="When enabled, public share URLs use https://{slug}.PUBLIC_BASE_DOMAIN",
            ),
        ),
        migrations.CreateModel(
            name="WorkspaceSlugHistory",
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
                ("old_slug", models.SlugField(db_index=True, max_length=48, unique=True)),
                ("changed_at", models.DateTimeField(auto_now_add=True)),
                (
                    "workspace",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="slug_history",
                        to="workspaces.workspace",
                    ),
                ),
            ],
            options={
                "db_table": "workspace_slug_history",
                "ordering": ["-changed_at"],
            },
        ),
        migrations.RunPython(backfill_workspace_slugs, migrations.RunPython.noop),
    ]
