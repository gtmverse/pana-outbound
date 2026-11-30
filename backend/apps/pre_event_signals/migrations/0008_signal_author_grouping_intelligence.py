# Author grouping + intelligence fields

from collections import defaultdict

from django.db import migrations, models


def merge_duplicate_signals(apps, schema_editor):
  SocialSignal = apps.get_model("pre_event_signals", "SocialSignal")

  groups: dict[tuple, list] = defaultdict(list)
  for signal in SocialSignal.objects.all().order_by("-signal_score", "-signal_date"):
    key = (signal.event_id, signal.platform, signal.social_handle)
    groups[key].append(signal)

  for rows in groups.values():
    if len(rows) <= 1:
      primary = rows[0]
      posts = []
      if primary.post_url or primary.post_content:
        posts.append(
          {
            "post_url": primary.post_url or "",
            "post_content": primary.post_content or "",
            "signal_date": (
              primary.signal_date.isoformat() if primary.signal_date else None
            ),
            "engagement_count": primary.engagement_count or 0,
            "signal_type": primary.signal_type,
          }
        )
      profile_url = primary.social_profile_url or ""
      author_kind = "company" if "/company/" in profile_url else "person"
      primary.author_kind = author_kind
      primary.intelligence_data = {"posts": posts, "post_count": len(posts)}
      primary.save(update_fields=["author_kind", "intelligence_data"])
      continue

    primary = rows[0]
    posts = []
    seen_urls: set[str] = set()
    signal_types = []
    total_engagement = 0

    for row in rows:
      url = (row.post_url or "").strip()
      if url and url in seen_urls:
        continue
      if url:
        seen_urls.add(url)
      posts.append(
        {
          "post_url": row.post_url or "",
          "post_content": row.post_content or "",
          "signal_date": row.signal_date.isoformat() if row.signal_date else None,
          "engagement_count": row.engagement_count or 0,
          "signal_type": row.signal_type,
        }
      )
      signal_types.append(row.signal_type)
      total_engagement += row.engagement_count or 0

    profile_url = primary.social_profile_url or ""
    author_kind = "company" if "/company/" in profile_url else "person"
    primary.author_kind = author_kind
    primary.engagement_count = total_engagement
    primary.intelligence_data = {
      "posts": posts,
      "post_count": len(posts),
      "signal_types_seen": list(dict.fromkeys(signal_types)),
    }
    primary.save(
      update_fields=[
        "author_kind",
        "engagement_count",
        "intelligence_data",
      ]
    )

    for duplicate in rows[1:]:
      duplicate.delete()


class Migration(migrations.Migration):

  dependencies = [
    ("pre_event_signals", "0007_rename_signal_accu_workspa_8a1f2d_idx_signal_accu_workspa_9ed091_idx_and_more"),
  ]

  operations = [
    migrations.AddField(
      model_name="socialsignal",
      name="author_kind",
      field=models.CharField(
        choices=[("person", "Person"), ("company", "Company")],
        default="person",
        max_length=20,
      ),
    ),
    migrations.AddField(
      model_name="socialsignal",
      name="intelligence_data",
      field=models.JSONField(blank=True, default=dict),
    ),
    migrations.RunPython(merge_duplicate_signals, migrations.RunPython.noop),
    migrations.AlterUniqueTogether(
      name="socialsignal",
      unique_together=set(),
    ),
    migrations.AddConstraint(
      model_name="socialsignal",
      constraint=models.UniqueConstraint(
        fields=("event", "platform", "social_handle"),
        name="unique_signal_author_per_event_platform",
      ),
    ),
    migrations.AddIndex(
      model_name="socialsignal",
      index=models.Index(
        fields=["event", "author_kind", "review_status"],
        name="social_sign_event_i_a1b2c3_idx",
      ),
    ),
  ]
