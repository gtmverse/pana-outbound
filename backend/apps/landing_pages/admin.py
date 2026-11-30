from django.contrib import admin

from .models import LandingPage


@admin.register(LandingPage)
class LandingPageAdmin(admin.ModelAdmin):
    list_display = ("name", "workspace", "is_default", "status", "updated_at")
    list_filter = ("is_default", "status")
    search_fields = ("name", "workspace__name")
