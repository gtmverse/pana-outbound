import uuid

from django.db import migrations, models
from django.db.models import Q


def backfill_person_linkedin_from_leads(apps, schema_editor):
    Lead = apps.get_model("leads", "Lead")
    Person = apps.get_model("leads", "Person")

    person_urls: dict[uuid.UUID, str] = {}
    for row in (
        Lead.objects.filter(linkedin_url__gt="")
        .order_by("-captured_at")
        .values_list("person_id", "linkedin_url")
    ):
        person_id, linkedin_url = row
        if person_id and person_id not in person_urls:
            person_urls[person_id] = linkedin_url

    for person_id, linkedin_url in person_urls.items():
        Person.objects.filter(id=person_id).filter(
            Q(linkedin_url__isnull=True) | Q(linkedin_url="")
        ).update(linkedin_url=linkedin_url)


def normalize_null_linkedin_urls(apps, schema_editor):
    Person = apps.get_model("leads", "Person")
    Person.objects.filter(linkedin_url__isnull=True).update(linkedin_url="")


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ("leads", "0022_rename_leads_workspa_captur_idx_leads_workspa_29320e_idx_and_more"),
    ]

    operations = [
        migrations.SeparateDatabaseAndState(
            state_operations=[
                migrations.AddField(
                    model_name="person",
                    name="linkedin_url",
                    field=models.URLField(
                        blank=True,
                        db_index=True,
                        default="",
                        max_length=500,
                    ),
                ),
            ],
            database_operations=[
                migrations.RunSQL(
                    sql="""
                        ALTER TABLE persons
                        ADD COLUMN IF NOT EXISTS linkedin_url varchar(500)
                        NOT NULL DEFAULT '';
                    """,
                    reverse_sql="""
                        ALTER TABLE persons DROP COLUMN IF EXISTS linkedin_url;
                    """,
                ),
                migrations.RunSQL(
                    sql="""
                        UPDATE persons
                        SET linkedin_url = ''
                        WHERE linkedin_url IS NULL;
                    """,
                    reverse_sql=migrations.RunSQL.noop,
                ),
                migrations.RunSQL(
                    sql="""
                        ALTER TABLE persons
                        ALTER COLUMN linkedin_url SET DEFAULT '';
                    """,
                    reverse_sql=migrations.RunSQL.noop,
                ),
                migrations.RunSQL(
                    sql="""
                        CREATE INDEX IF NOT EXISTS persons_linkedin_url_idx
                        ON persons (linkedin_url);
                    """,
                    reverse_sql="""
                        DROP INDEX IF EXISTS persons_linkedin_url_idx;
                    """,
                ),
            ],
        ),
        migrations.RunPython(normalize_null_linkedin_urls, noop_reverse),
        migrations.RunPython(backfill_person_linkedin_from_leads, noop_reverse),
    ]
