import uuid

from django.conf import settings
from django.db import models


class IndividualQrLink(models.Model):
    """Public target for an individual QR that cannot be encoded directly (file or link list)."""

    KIND_FILE = "file"
    KIND_MULTI = "multi"
    KIND_WEBSITE = "website"
    KIND_IMAGES = "images"
    KIND_VCARD = "vcard"
    KIND_VIDEO = "video"
    KIND_SOCIALS = "socials"
    KIND_APP = "app"
    KIND_CHOICES = [
        (KIND_WEBSITE, "Website"),
        (KIND_FILE, "File"),
        (KIND_IMAGES, "Images"),
        (KIND_VCARD, "vCard"),
        (KIND_VIDEO, "Video"),
        (KIND_MULTI, "Multi URL"),
        (KIND_SOCIALS, "Socials"),
        (KIND_APP, "App"),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        "workspaces.Workspace",
        on_delete=models.CASCADE,
        related_name="individual_qr_links",
    )
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="individual_qr_links",
    )
    slug = models.SlugField(max_length=32, unique=True)
    kind = models.CharField(max_length=12, choices=KIND_CHOICES)
    title = models.CharField(max_length=200, blank=True)
    file_url = models.URLField(max_length=2000, blank=True)
    file_name = models.CharField(max_length=255, blank=True)
    links = models.JSONField(default=list, blank=True)
    content = models.JSONField(default=dict, blank=True)
    track_gps = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "individual_qr_links"

    def __str__(self):
        return self.slug


class IndividualQrScan(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    link = models.ForeignKey(
        IndividualQrLink,
        on_delete=models.CASCADE,
        related_name="scans",
    )
    latitude = models.FloatField(null=True, blank=True)
    longitude = models.FloatField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "individual_qr_scans"
        ordering = ["-created_at"]
