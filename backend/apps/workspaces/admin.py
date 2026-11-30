from django.contrib import admin

from .models import (
    Workspace,
    WorkspaceMembership,
    WorkspaceICPConfig,
    WorkspaceICPProfile,
    WorkspaceCompanyProfile,
    WorkspaceCompetitor,
    WorkspaceICPOption,
    WorkspacePublicHost,
)

@admin.register(Workspace)
class WorkspaceAdmin(admin.ModelAdmin):
    pass

@admin.register(WorkspaceMembership)
class WorkspaceMembershipAdmin(admin.ModelAdmin):
    pass

@admin.register(WorkspaceICPConfig)
class WorkspaceICPConfigAdmin(admin.ModelAdmin):
    pass


@admin.register(WorkspaceICPProfile)
class WorkspaceICPProfileAdmin(admin.ModelAdmin):
    list_display = ("name", "workspace", "is_default", "updated_at")
    search_fields = ("name", "workspace__name")


@admin.register(WorkspaceCompanyProfile)
class WorkspaceCompanyProfileAdmin(admin.ModelAdmin):
    list_display = ("name", "workspace", "website")
    search_fields = ("name", "workspace__name")


@admin.register(WorkspaceCompetitor)
class WorkspaceCompetitorAdmin(admin.ModelAdmin):
    list_display = ("name", "domain", "workspace")
    search_fields = ("name", "domain", "workspace__name")


@admin.register(WorkspaceICPOption)
class WorkspaceICPOptionAdmin(admin.ModelAdmin):
    list_display = ("value", "type", "workspace", "sort_order", "created_at")
    list_filter = ("type",)
    search_fields = ("value", "workspace__name")
    readonly_fields = ("normalized_value", "created_at", "updated_at")
    raw_id_fields = ("workspace", "created_by")


@admin.register(WorkspacePublicHost)
class WorkspacePublicHostAdmin(admin.ModelAdmin):
    list_display = (
        "hostname",
        "workspace",
        "service_type",
        "status",
        "is_primary",
        "verified_at",
    )
    list_filter = ("status", "service_type", "provider")
    search_fields = ("hostname", "workspace__name")