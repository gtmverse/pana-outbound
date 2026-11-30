from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("users", "0029_alter_authaudit_event_type"),
    ]

    operations = [
        migrations.SeparateDatabaseAndState(
            state_operations=[
                migrations.AddField(
                    model_name="businesscard",
                    name="qr_design",
                    field=models.JSONField(blank=True, default=dict),
                ),
            ],
            database_operations=[
                migrations.RunSQL(
                    sql=(
                        "ALTER TABLE business_cards "
                        "ADD COLUMN IF NOT EXISTS qr_design jsonb NOT NULL DEFAULT '{}'::jsonb;"
                    ),
                    reverse_sql=(
                        "ALTER TABLE business_cards DROP COLUMN IF EXISTS qr_design;"
                    ),
                ),
            ],
        ),
    ]
