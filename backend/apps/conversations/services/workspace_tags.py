"""
The workspace's tags, the only ones the AI may suggest for a lead. A lead stores a tag as
{"tag_id", "title", "color"} (as the tag picker and CSV import write it); the AI never creates one.
"""
from django.db.models import Q

from apps.tags.models import Tag


def _tags(workspace_id):
    """Workspace tags, then the system defaults, by title (case-insensitive, first one wins)."""
    tags = {}
    query = Tag.objects.filter(Q(workspace_id=workspace_id) | Q(is_system_default=True, workspace__isnull=True))
    for tag in query.order_by('is_system_default', 'created_at').only('tag_id', 'title', 'color'):
        title = (tag.title or '').strip()
        if title:
            tags.setdefault(title.casefold(), tag)
    return tags


def workspace_tag_titles(workspace_id):
    if not workspace_id:
        return []
    return [tag.title.strip() for tag in _tags(workspace_id).values()]


def lead_tags(workspace_id, titles):
    """The lead-tag entries for these titles; a title the workspace has no tag for is dropped."""
    tags = _tags(workspace_id) if workspace_id else {}
    picked, seen = [], set()
    for title in titles or ():
        if isinstance(title, dict):
            title = title.get('title') or title.get('value')
        tag = tags.get(str(title or '').strip().casefold())
        if tag and tag.tag_id not in seen:
            seen.add(tag.tag_id)
            picked.append({'tag_id': str(tag.tag_id), 'title': tag.title.strip(), 'color': tag.color})
    return picked
