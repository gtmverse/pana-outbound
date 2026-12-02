from django.db import migrations

from apps.workspaces.services.icp_options import seed_system_options


def seed(apps, schema_editor):
    seed_system_options(apps.get_model("workspaces", "WorkspaceICPOption"))


class Migration(migrations.Migration):
    dependencies = [("workspaces", "0001_initial")]
    operations = [migrations.RunPython(seed, migrations.RunPython.noop)]
