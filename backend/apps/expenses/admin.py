from django.contrib import admin

from .models import (
    ExpenseActivity,
)

@admin.register(ExpenseActivity)
class ExpenseActivityAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "expense",
        "user",
        "action",
        "created_at",
    )

    search_fields = (
        "expense__id",
        "user__email",
        "action",
    )

    list_filter = (
        "action",
        "created_at",
    )

    readonly_fields = (
        "id",
        "expense",
        "user",
        "action",
        "details",
        "changes",
        "created_at",
    )