from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('linkedin_campaigns', '0026_add_linkedin_auth_state'),
    ]

    operations = [
        migrations.AddField(
            model_name='linkedinsequenceenrollment',
            name='inbox_handled_at',
            field=models.DateTimeField(
                blank=True,
                help_text='When a rep marked this reply thread handled in Campaign Replies.',
                null=True,
            ),
        ),
    ]
