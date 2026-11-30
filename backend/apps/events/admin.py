from django.contrib import admin
from .models import Event, DiscoveredEvent, EventActivation, TouchpointType


@admin.register(Event)
class EventAdmin(admin.ModelAdmin):
    pass


@admin.register(DiscoveredEvent)
class DiscoveredEventAdmin(admin.ModelAdmin):
    pass


@admin.register(TouchpointType)
class TouchpointTypeAdmin(admin.ModelAdmin):
    list_display = ("name", "workspace", "is_default", "is_active", "sort_order")
    list_filter = ("is_default", "is_active")
    search_fields = ("name",)


@admin.register(EventActivation)
class EventActivationAdmin(admin.ModelAdmin):
    list_display = ("name", "event", "touchpoint_type", "status", "allocated_budget")
    list_filter = ("status",)
    search_fields = ("name",)