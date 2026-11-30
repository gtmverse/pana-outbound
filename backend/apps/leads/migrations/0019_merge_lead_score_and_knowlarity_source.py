# Merge parallel 0018 leads migrations (lead_score nullable + knowlarity source).

from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ('leads', '0018_alter_lead_lead_score_nullable'),
        ('leads', '0018_alter_lead_source_knowlarity'),
    ]

    operations = []
