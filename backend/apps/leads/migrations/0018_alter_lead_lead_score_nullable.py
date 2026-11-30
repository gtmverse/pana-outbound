from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('leads', '0017_alter_leadstatus_is_system'),
    ]

    operations = [
        migrations.AlterField(
            model_name='lead',
            name='lead_score',
            field=models.IntegerField(blank=True, default=None, null=True),
        ),
    ]
