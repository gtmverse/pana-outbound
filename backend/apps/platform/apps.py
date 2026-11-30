from django.apps import AppConfig
from django.db.backends.signals import connection_created


def _enable_pgvector(sender, connection, **kwargs):
    """Ensure `vector` exists before syncdb/migrate create embedding columns."""
    if connection.vendor != "postgresql":
        return
    try:
        with connection.cursor() as cursor:
            cursor.execute("CREATE EXTENSION IF NOT EXISTS vector")
    except Exception:
        # Vanilla Postgres without pgvector installed — embeddings stay disabled.
        pass


class PlatformConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.platform"
    label = "platform"
    verbose_name = "Platform Admin"

    def ready(self):
        connection_created.connect(_enable_pgvector)
        from apps.platform import signals  # noqa: F401
