# Repair: 0008 was recorded as applied on some envs without creating columns
# (broken module-level operations). Event delete SET_NULLs target_event_id and 500s.

from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ("platform", "0009_sitescrapejob_directory_entry_and_more"),
    ]

    operations = [
        migrations.SeparateDatabaseAndState(
            state_operations=[],
            database_operations=[
                migrations.RunSQL(
                    sql="""
                    ALTER TABLE platform_site_scrape_jobs
                      ADD COLUMN IF NOT EXISTS directory_entry_id uuid NULL
                        REFERENCES event_directory_entries(id) ON DELETE SET NULL;
                    ALTER TABLE platform_site_scrape_jobs
                      ADD COLUMN IF NOT EXISTS publish_stats jsonb NOT NULL DEFAULT '{}'::jsonb;
                    ALTER TABLE platform_site_scrape_jobs
                      ADD COLUMN IF NOT EXISTS published_at timestamp with time zone NULL;
                    ALTER TABLE platform_site_scrape_jobs
                      ADD COLUMN IF NOT EXISTS target_event_id uuid NULL
                        REFERENCES events(id) ON DELETE SET NULL;
                    """,
                    reverse_sql=migrations.RunSQL.noop,
                ),
            ],
        ),
    ]
