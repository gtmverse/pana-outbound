# Migration: Align linkedin_send_logs to match the current model schema.
#
# The PRODUCTION DB had an old schema that was missing several columns Django
# expects (workspace_id, recipient_linkedin_url, sent_at, created_at, etc.)
# and had stale legacy columns (executed_at, action_type, provider, …).
#
# On a FRESH (test) DB, 0001_initial already creates the correct schema,
# so every ALTER below uses IF NOT EXISTS / DO-IF guards so it is fully
# idempotent on both production and test databases.
from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ('linkedin_campaigns', '0001_initial'),
        ('workspaces', '0022_workspace_deletion_scheduled'),
    ]

    operations = [
        # ── 1. Add columns that were missing in the old production schema ──
        migrations.RunSQL(
            sql="""
            ALTER TABLE linkedin_send_logs
                ADD COLUMN IF NOT EXISTS workspace_id UUID,
                ADD COLUMN IF NOT EXISTS recipient_linkedin_url VARCHAR(500) DEFAULT '',
                ADD COLUMN IF NOT EXISTS source VARCHAR(32) DEFAULT '',
                ADD COLUMN IF NOT EXISTS sender_connection_id UUID,
                ADD COLUMN IF NOT EXISTS unipile_message_id VARCHAR(255) DEFAULT '',
                ADD COLUMN IF NOT EXISTS replied_at TIMESTAMP WITH TIME ZONE,
                ADD COLUMN IF NOT EXISTS sent_at TIMESTAMP WITH TIME ZONE,
                ADD COLUMN IF NOT EXISTS created_at TIMESTAMP WITH TIME ZONE DEFAULT now();

            -- Backfill workspace_id from related campaign (production rows)
            UPDATE linkedin_send_logs sl
            SET workspace_id = c.workspace_id
            FROM linkedin_campaigns c
            WHERE sl.campaign_id = c.id
              AND sl.workspace_id IS NULL;

            -- Ensure text columns are never null
            UPDATE linkedin_send_logs SET recipient_linkedin_url = ''
              WHERE recipient_linkedin_url IS NULL;
            UPDATE linkedin_send_logs SET source = ''
              WHERE source IS NULL;
            UPDATE linkedin_send_logs SET unipile_message_id = ''
              WHERE unipile_message_id IS NULL;

            -- Migrate executed_at -> sent_at only when that legacy column exists
            DO $$
            BEGIN
              IF EXISTS (
                SELECT 1 FROM information_schema.columns
                WHERE table_name = 'linkedin_send_logs' AND column_name = 'executed_at'
              ) THEN
                UPDATE linkedin_send_logs
                SET sent_at = executed_at
                WHERE sent_at IS NULL;
              END IF;
            END $$;

            -- Back-fill created_at for old rows
            UPDATE linkedin_send_logs
            SET created_at = COALESCE(sent_at, now())
            WHERE created_at IS NULL;
            """,
            reverse_sql="""
            ALTER TABLE linkedin_send_logs
                DROP COLUMN IF EXISTS workspace_id,
                DROP COLUMN IF EXISTS recipient_linkedin_url,
                DROP COLUMN IF EXISTS source,
                DROP COLUMN IF EXISTS sender_connection_id,
                DROP COLUMN IF EXISTS unipile_message_id,
                DROP COLUMN IF EXISTS replied_at,
                DROP COLUMN IF EXISTS sent_at,
                DROP COLUMN IF EXISTS created_at;
            """,
        ),

        # ── 2. Drop stale legacy columns (only if they still exist) ───────
        migrations.RunSQL(
            sql="""
            DO $$
            BEGIN
              IF EXISTS (SELECT 1 FROM information_schema.columns
                         WHERE table_name='linkedin_send_logs' AND column_name='executed_at')
              THEN ALTER TABLE linkedin_send_logs DROP COLUMN executed_at; END IF;

              IF EXISTS (SELECT 1 FROM information_schema.columns
                         WHERE table_name='linkedin_send_logs' AND column_name='action_type')
              THEN ALTER TABLE linkedin_send_logs DROP COLUMN action_type; END IF;

              IF EXISTS (SELECT 1 FROM information_schema.columns
                         WHERE table_name='linkedin_send_logs' AND column_name='provider')
              THEN ALTER TABLE linkedin_send_logs DROP COLUMN provider; END IF;

              IF EXISTS (SELECT 1 FROM information_schema.columns
                         WHERE table_name='linkedin_send_logs' AND column_name='response_data')
              THEN ALTER TABLE linkedin_send_logs DROP COLUMN response_data; END IF;

              IF EXISTS (SELECT 1 FROM information_schema.columns
                         WHERE table_name='linkedin_send_logs' AND column_name='sequence_id')
              THEN ALTER TABLE linkedin_send_logs DROP COLUMN sequence_id; END IF;
            END $$;
            """,
            reverse_sql="SELECT 1;",
        ),
    ]
