from django.contrib import admin

from .models import (
    AccountClosureFeedback,
    BusinessCard,
    BusinessCardImage,
    User
)

@admin.register(User)

@admin.register(BusinessCard)
class BusinessCardAdmin(admin.ModelAdmin):
    pass


@admin.register(BusinessCardImage)
class BusinessCardImageAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "business_card",
        "workspace",
        "user",
        "created_at",
    )

    search_fields = (
        "user__email",
        "business_card__id",
        "workspace__name",
    )

    list_filter = (
        "workspace",
        "created_at",
    )

    readonly_fields = (
        "id",
        "created_at",
        "updated_at",
    )

@admin.register(AccountClosureFeedback)
class AccountClosureFeedbackAdmin(admin.ModelAdmin):
    list_display = ('email', 'reason', 'plan_tier', 'created_at')
    list_filter = ('reason', 'plan_tier')
    search_fields = ('email', 'detail')
    readonly_fields = ('user', 'email', 'plan_tier', 'workspace_ids', 'reason', 'detail', 'created_at')
