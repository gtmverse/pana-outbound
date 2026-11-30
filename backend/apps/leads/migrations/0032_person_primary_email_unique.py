from django.db import migrations, models


def assert_no_duplicate_emails(apps, schema_editor):
    Person = apps.get_model("leads", "Person")
    duplicate = (
        Person.objects.exclude(primary_email__isnull=True)
        .exclude(primary_email="")
        .values("primary_email")
        .annotate(cnt=models.Count("id"))
        .filter(cnt__gt=1)
        .order_by("primary_email")
        .first()
    )
    if duplicate:
        email = duplicate["primary_email"]
        raise RuntimeError(
            f"Duplicate persons still exist for email {email!r}. "
            "Run: python manage.py merge_duplicate_persons"
        )


class Migration(migrations.Migration):

    dependencies = [
        ("leads", "0031_lead_state"),
    ]

    operations = [
        migrations.RunPython(assert_no_duplicate_emails, migrations.RunPython.noop),
        migrations.AddConstraint(
            model_name="person",
            constraint=models.UniqueConstraint(
                fields=["primary_email"],
                condition=models.Q(primary_email__isnull=False)
                & ~models.Q(primary_email=""),
                name="unique_person_primary_email",
            ),
        ),
    ]
