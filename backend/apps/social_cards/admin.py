from django.contrib import admin

from .models import EventSocialCard


@admin.register(EventSocialCard)
class EventSocialCardAdmin(admin.ModelAdmin):
    list_display = ("template_id", "event", "variant", "created_at")
    list_filter = ("template_id", "variant")
    search_fields = ("prompt", "event__name")
