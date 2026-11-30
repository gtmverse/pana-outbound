# Generated manually for Phase 3 — optional sub-team on leads

from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ('teams', '0001_initial'),
        ('leads', '0010_rename_demo_bookings_ws_src_idx_demo_bookin_workspa_9207c1_idx_and_more'),
    ]

    operations = [
        migrations.AddField(
            model_name='lead',
            name='team',
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name='leads',
                to='teams.team',
            ),
        ),
    ]
