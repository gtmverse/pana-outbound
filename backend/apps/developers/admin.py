from django.contrib import admin

from apps.developers.models import (
    WorkspaceAccessToken,
    WorkspaceWebhook,
    WorkspaceWebhookDelivery,
    WorkspaceWebhookEvent,
)


@admin.register(WorkspaceAccessToken)
class WorkspaceAccessTokenAdmin(admin.ModelAdmin):
    list_display = ('name', 'token_prefix', 'workspace', 'is_active', 'last_used_at', 'created_at')
    list_filter = ('is_active',)
    search_fields = ('name', 'token_prefix')


@admin.register(WorkspaceWebhook)
class WorkspaceWebhookAdmin(admin.ModelAdmin):
    list_display = ('target_url', 'workspace', 'is_active', 'created_at')
    list_filter = ('is_active',)


admin.site.register(WorkspaceWebhookEvent)
admin.site.register(WorkspaceWebhookDelivery)
