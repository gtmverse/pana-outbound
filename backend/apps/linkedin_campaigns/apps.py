from django.apps import AppConfig


class LinkedInCampaignsConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'apps.linkedin_campaigns'
    label = 'linkedin_campaigns'

    def ready(self):
        import apps.linkedin_campaigns.signals  # noqa: F401
