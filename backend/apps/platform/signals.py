from django.db.models.signals import post_save
from django.dispatch import receiver

from apps.platform.models.event_directory import EventDirectoryEntry
from apps.platform.services.directory_embeddings import (
    embedding_sync_skipped,
    sync_entry_embedding,
)


@receiver(post_save, sender=EventDirectoryEntry)
def embed_published_directory_entry(sender, instance, **kwargs):
    """Index manually created/published rows (and any other single-row save)."""
    if embedding_sync_skipped():
        return
    if getattr(instance, "_skip_embedding_sync", False):
        return
    sync_entry_embedding(instance)
