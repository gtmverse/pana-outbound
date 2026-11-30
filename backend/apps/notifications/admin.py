from django.contrib import admin
from .models import Notification, NotificationEvent, UserDevice


@admin.register(NotificationEvent)
class NotificationEventAdmin(admin.ModelAdmin):
    list_display = ('event_type', 'workspace', 'status', 'created_at', 'processed_at')
    list_filter = ('status', 'event_type')
    search_fields = ('event_type',)
    readonly_fields = ('id', 'created_at', 'processed_at')
    ordering = ('-created_at',)


@admin.register(UserDevice)
class UserDeviceAdmin(admin.ModelAdmin):
    list_display = ('user', 'platform', 'last_active_at', 'created_at')
    list_filter = ('platform',)
    search_fields = ('user__email',)
    readonly_fields = ('id', 'created_at')
    ordering = ('-last_active_at',)


@admin.register(Notification)
class NotificationAdmin(admin.ModelAdmin):
    list_display = ('title', 'category', 'verb', 'recipient', 'is_read', 'group_count', 'created_at')
    list_filter = ('category', 'is_read', 'is_archived')
    search_fields = ('title', 'description')
    readonly_fields = ('id', 'created_at', 'updated_at')
    ordering = ('-created_at',)
