from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ('workspaces', '0019_disable_workspace_subdomains'),
        ('leads', '0019_merge_lead_score_and_knowlarity_source'),
    ]

    operations = [
        migrations.AddField(
            model_name='lead',
            name='workspace',
            field=models.ForeignKey(
                blank=True,
                db_index=True,
                null=True,
                on_delete=django.db.models.deletion.CASCADE,
                related_name='leads',
                to='workspaces.workspace',
            ),
        ),
        migrations.AddField(
            model_name='lead',
            name='workspace_assignment_source',
            field=models.CharField(
                blank=True,
                choices=[('explicit', 'Explicit'), ('inferred', 'Inferred')],
                default='',
                max_length=20,
            ),
        ),
        migrations.AddIndex(
            model_name='lead',
            index=models.Index(fields=['workspace', 'captured_at'], name='leads_workspa_captur_idx'),
        ),
        migrations.AddIndex(
            model_name='lead',
            index=models.Index(fields=['workspace', 'status'], name='leads_workspa_status_idx'),
        ),
    ]
