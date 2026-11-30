# event-management/backend/apps/users/models/business_card_image.py
import uuid

from django.conf import settings
from django.db import models

from apps.workspaces.models import Workspace
from .business_card import BusinessCard


class BusinessCardImage(models.Model):
    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )

    business_card = models.OneToOneField(
        BusinessCard,
        on_delete=models.CASCADE,
        related_name="card_image",
    )

    workspace = models.ForeignKey(
        Workspace,
        on_delete=models.CASCADE,
        related_name="business_card_images",
    )

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="business_card_images",
    )

    image_url = models.URLField()

    created_at = models.DateTimeField(auto_now_add=True)

    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "business_card_images"

    def __str__(self):
        return f"{self.user} - {self.business_card_id}"