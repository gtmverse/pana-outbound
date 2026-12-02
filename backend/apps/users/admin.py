from django.contrib import admin

from .models import AccountClosureFeedback, User


@admin.register(User)
class UserAdmin(admin.ModelAdmin):
    pass


@admin.register(AccountClosureFeedback)
class AccountClosureFeedbackAdmin(admin.ModelAdmin):
    list_display = ('email', 'reason', 'plan_tier', 'created_at')
    list_filter = ('reason', 'plan_tier')
    search_fields = ('email', 'detail')
    readonly_fields = ('user', 'email', 'plan_tier', 'workspace_ids', 'reason', 'detail', 'created_at')
