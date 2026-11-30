from django.contrib import admin

from .models import QRCode, QRScan


@admin.register(QRCode)
class QRCodeAdmin(admin.ModelAdmin):
    list_display = ("label", "slug", "type", "event", "is_enabled", "created_at")
    search_fields = ("label", "slug")
    list_filter = ("type", "is_enabled", "gated")


@admin.register(QRScan)
class QRScanAdmin(admin.ModelAdmin):
    list_display = ("qr_code", "scanned_at", "device_type", "country", "is_unique")
    list_filter = ("device_type", "is_unique")
