from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("pre_event_signals", "0001_initial"),
    ]

    operations = [
        migrations.AlterField(
            model_name="socialsignal",
            name="signal_type",
            field=models.CharField(
                choices=[
                    ("speaker_post", "Speaker post"),
                    ("speaker_engagement", "Speaker engagement"),
                    ("hashtag_post", "Hashtag post"),
                    ("comment", "Comment"),
                    ("like", "Like"),
                    ("repost", "Repost"),
                    ("event_page_rsvp", "Event page RSVP"),
                    ("profile_mention", "Profile mention"),
                ],
                max_length=30,
            ),
        ),
    ]
