"""
Card engagement tracking models.

These extend BusinessCardScan to cover the full funnel:
- BusinessCardView: someone opened the public business-card page.
- BusinessCardContactDownload: someone saved the card (vCard / "Save contact").
- BusinessCardLinkTap: someone clicked a link on the card (URL, email, phone,
  social, etc.).

All three are anonymous (`visitor_id` is a client-supplied string) and mirror
the shape of BusinessCardScan so aggregations across the four tables look
similar.
"""

import uuid

from django.db import models


class BusinessCardView(models.Model):
    """One view of a public business-card page by an anonymous visitor."""

    SOURCE_CHOICES = [
        ("share_link", "Share link"),
        ("qr_code", "QR code"),
        ("accessory", "Popl accessory"),
        ("direct", "Direct"),
        ("unknown", "Unknown"),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    business_card = models.ForeignKey(
        "users.BusinessCard",
        on_delete=models.CASCADE,
        related_name="views",
    )
    visitor_id = models.CharField(max_length=255)
    source = models.CharField(
        max_length=20, choices=SOURCE_CHOICES, default="unknown"
    )
    ip_address = models.GenericIPAddressField(null=True, blank=True)
    user_agent = models.TextField(null=True, blank=True)
    referrer = models.TextField(null=True, blank=True)
    viewed_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "business_card_views"
        ordering = ["-viewed_at"]
        indexes = [
            models.Index(fields=["business_card", "viewed_at"]),
            models.Index(fields=["viewed_at"]),
        ]

    def __str__(self):
        return f"View for {self.business_card_id} by {self.visitor_id}"


class BusinessCardContactDownload(models.Model):
    """One contact save / vCard download of a business card."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    business_card = models.ForeignKey(
        "users.BusinessCard",
        on_delete=models.CASCADE,
        related_name="contact_downloads",
    )
    visitor_id = models.CharField(max_length=255)
    ip_address = models.GenericIPAddressField(null=True, blank=True)
    user_agent = models.TextField(null=True, blank=True)
    downloaded_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "business_card_contact_downloads"
        ordering = ["-downloaded_at"]
        indexes = [
            models.Index(fields=["business_card", "downloaded_at"]),
            models.Index(fields=["downloaded_at"]),
        ]

    def __str__(self):
        return (
            f"ContactDownload for {self.business_card_id} by {self.visitor_id}"
        )


class BusinessCardLinkTap(models.Model):
    """One tap on a link (URL, email, phone, social, etc.) on a card."""

    LINK_TYPE_CHOICES = [
        ("url", "URL"),
        ("email", "Email"),
        ("phone", "Phone"),
        ("social", "Social"),
        ("address", "Address"),
        ("custom", "Custom"),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    business_card = models.ForeignKey(
        "users.BusinessCard",
        on_delete=models.CASCADE,
        related_name="link_taps",
    )
    visitor_id = models.CharField(max_length=255)
    link_url = models.TextField(blank=True, default="")
    link_label = models.CharField(max_length=255, blank=True, default="")
    link_type = models.CharField(
        max_length=20, choices=LINK_TYPE_CHOICES, default="url"
    )
    ip_address = models.GenericIPAddressField(null=True, blank=True)
    user_agent = models.TextField(null=True, blank=True)
    tapped_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "business_card_link_taps"
        ordering = ["-tapped_at"]
        indexes = [
            models.Index(fields=["business_card", "tapped_at"]),
            models.Index(fields=["tapped_at"]),
            models.Index(fields=["link_type"]),
        ]

    def __str__(self):
        return f"LinkTap({self.link_type}) for {self.business_card_id}"
