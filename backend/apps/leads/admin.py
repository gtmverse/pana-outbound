from django.contrib import admin
from .models import Lead, DemoBooking, WorkspaceContact


@admin.register(Lead)
class LeadAdmin(admin.ModelAdmin):
    pass


@admin.register(DemoBooking)
class DemoBookingAdmin(admin.ModelAdmin):
    pass


@admin.register(WorkspaceContact)
class WorkspaceContactAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "workspace",
        "person",
        "pana_lifecycle_stage",
        "contact_origin",
        "updated_at",
    )
    list_filter = ("pana_lifecycle_stage", "contact_origin")
    search_fields = ("person__full_name", "person__primary_email")