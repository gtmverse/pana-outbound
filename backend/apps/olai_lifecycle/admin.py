from django.contrib import admin

from apps.olai_lifecycle.models import (
    LifecycleEmailSend,
    MarketingEmailConsent,
    ProductSignal,
)


@admin.register(ProductSignal)
class ProductSignalAdmin(admin.ModelAdmin):
    list_display = ('email', 'signal_type', 'occurred_at', 'source', 'hubspot_synced_at')
    list_filter = ('signal_type', 'source')
    search_fields = ('email', 'user__id')
    raw_id_fields = ('user',)


@admin.register(MarketingEmailConsent)
class MarketingEmailConsentAdmin(admin.ModelAdmin):
    list_display = ('user', 'granted', 'wording_version', 'source', 'recorded_at')
    list_filter = ('granted', 'source')
    search_fields = ('user__email',)
    raw_id_fields = ('user',)


@admin.register(LifecycleEmailSend)
class LifecycleEmailSendAdmin(admin.ModelAdmin):
    list_display = ('user', 'email_type', 'status', 'reason', 'attempts', 'submitted_at', 'updated_at')
    list_filter = ('email_type', 'status', 'reason')
    search_fields = ('user__email',)
    raw_id_fields = ('user',)
    readonly_fields = ('dispatch_id', 'dispatched_at', 'submitted_at', 'created_at', 'updated_at')
