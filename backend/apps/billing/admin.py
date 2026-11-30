from django.contrib import admin

from apps.billing.models import (
    CreditLedgerEntry,
    RevenueCatWebhookEvent,
    StripeWebhookEvent,
    WorkspaceCreditBalance,
    WorkspacePlanOverride,
)


@admin.register(StripeWebhookEvent)
class StripeWebhookEventAdmin(admin.ModelAdmin):
    list_display = ('id', 'event_type', 'received_at')
    list_filter = ('event_type',)
    search_fields = ('id', 'event_type')
    readonly_fields = ('id', 'event_type', 'received_at')


@admin.register(WorkspacePlanOverride)
class WorkspacePlanOverrideAdmin(admin.ModelAdmin):
    list_display = (
        'workspace',
        'enabled',
        'effective_plan_tier',
        'expires_at',
        'updated_at',
    )
    list_filter = ('enabled',)
    search_fields = ('workspace__name', 'effective_plan_tier', 'notes')
    raw_id_fields = ('workspace', 'updated_by')
    readonly_fields = ('created_at', 'updated_at')


@admin.register(RevenueCatWebhookEvent)
class RevenueCatWebhookEventAdmin(admin.ModelAdmin):
    list_display = ('id', 'event_type', 'received_at')
    list_filter = ('event_type',)
    search_fields = ('id', 'event_type')
    readonly_fields = ('id', 'event_type', 'received_at')


@admin.register(WorkspaceCreditBalance)
class WorkspaceCreditBalanceAdmin(admin.ModelAdmin):
    list_display = (
        'workspace',
        'balance',
        'lifetime_debited',
        'lifetime_credited',
        'updated_at',
    )
    search_fields = ('workspace__name',)
    readonly_fields = ('workspace', 'updated_at')


@admin.register(CreditLedgerEntry)
class CreditLedgerEntryAdmin(admin.ModelAdmin):
    list_display = (
        'created_at',
        'workspace',
        'direction',
        'source',
        'feature',
        'credits',
        'raw_quantity',
        'raw_unit',
    )
    list_filter = ('direction', 'source', 'feature')
    search_fields = ('idempotency_key', 'reference_id', 'source', 'feature')
    readonly_fields = (
        'id',
        'workspace',
        'user',
        'direction',
        'source',
        'feature',
        'raw_unit',
        'raw_quantity',
        'multiplier',
        'credits',
        'idempotency_key',
        'reference_type',
        'reference_id',
        'metadata',
        'created_at',
    )
    date_hierarchy = 'created_at'
