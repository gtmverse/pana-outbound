from django.apps import AppConfig


class LandingPagesConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.landing_pages"
    verbose_name = "Landing pages"

    def ready(self):
        import apps.landing_pages.signals  # noqa: F401
