import uuid
from django.db import models

class BusinessCardTemplate(models.Model):
    """Configuration for business card templates in a workspace."""
    
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        'workspaces.Workspace',
        on_delete=models.CASCADE,
        related_name='business_card_templates'
    )
    name = models.CharField(max_length=255, default="Default Template")
    
    # Visual Configuration
    layout_id = models.CharField(max_length=50, default='template-6')
    colors = models.JSONField(default=dict, blank=True)
    # Optional banner image rendered in the card (stored in S3)
    banner_image_url = models.CharField(
        max_length=500,
        blank=True,
        null=True,
        help_text="Public URL of the banner image for this template",
    )
    # Optional sample profile photo for template editor preview only (S3 URL).
    sample_avatar_image_url = models.CharField(
        max_length=500,
        blank=True,
        null=True,
        help_text="Public URL of a sample avatar for editor preview (not member cards)",
    )
    
    # Field Configuration
    # List of field keys that are enabled (e.g., ['full_name', 'designation', 'phone_number'])
    enabled_fields = models.JSONField(default=list, blank=True)
    
    # List of field keys that are mandatory
    required_fields = models.JSONField(default=list, blank=True)
    
    # Field labels overrides (optional if we want to allow renaming fields)
    field_labels = models.JSONField(default=dict, blank=True)
    
    is_active = models.BooleanField(default=False)

    # Left vs center content alignment for portrait templates (preview + PNG render).
    content_alignment = models.CharField(
        max_length=32,
        default="center",
        choices=[("left", "Left"), ("center", "Center")],
    )

    # Lead capture form (JSON): enabled, form_first, header, fields, cta_label, disclaimer, hidden_fields.
    lead_capture_config = models.JSONField(default=dict, blank=True)

    # Sample contact rows for template editor preview only (list of {type, url}).
    sample_social_links = models.JSONField(
        default=list,
        blank=True,
        help_text="Sample social/contact links for editor preview only",
    )

    # Shared links merged onto every card using this template (Popl-style "common links").
    common_social_links = models.JSONField(
        default=list,
        blank=True,
        help_text="Links applied to all member cards (merged with per-card social_links)",
    )

    members_can_self_assign = models.BooleanField(
        default=False,
        help_text="If True, non-admin members may switch their card to this template",
    )

    sample_company_logo_url = models.CharField(
        max_length=500,
        blank=True,
        null=True,
        help_text="Public URL of sample company logo on cover (editor preview)",
    )

    sample_badge_logo_url = models.CharField(
        max_length=500,
        blank=True,
        null=True,
        help_text="Optional sample logo on avatar badge; falls back to cover logo",
    )

    virtual_background_image_url = models.CharField(
        max_length=500,
        blank=True,
        null=True,
        help_text="Public URL of custom virtual background image (Zoom/Teams, S3)",
    )

    virtual_background_config = models.JSONField(
        default=dict,
        blank=True,
        help_text="Saved Zoom/Teams virtual background options (QR position, size, etc.)",
    )

    # Bumped when layout/colors/fields/banner change so cards can detect stale renders.
    config_version = models.PositiveIntegerField(default=1)
    
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'business_card_templates'
        ordering = ['-created_at']

    def _card_affecting_config_changed(self, old) -> bool:
        return (
            old.layout_id != self.layout_id
            or old.colors != self.colors
            or old.banner_image_url != self.banner_image_url
            or getattr(old, "sample_company_logo_url", None) != getattr(
                self, "sample_company_logo_url", None
            )
            or getattr(old, "sample_badge_logo_url", None) != getattr(
                self, "sample_badge_logo_url", None
            )
            or getattr(old, "virtual_background_image_url", None) != getattr(
                self, "virtual_background_image_url", None
            )
            or getattr(old, "virtual_background_config", None)
            != getattr(self, "virtual_background_config", None)
            or old.enabled_fields != self.enabled_fields
            or old.required_fields != self.required_fields
            or old.field_labels != self.field_labels
            or getattr(old, "content_alignment", None) != self.content_alignment
        )

    def save(self, *args, **kwargs):
        if self.pk:
            previous = BusinessCardTemplate.objects.filter(pk=self.pk).only(
                "layout_id",
                "colors",
                "banner_image_url",
                "sample_company_logo_url",
                "sample_badge_logo_url",
                "virtual_background_image_url",
                "virtual_background_config",
                "enabled_fields",
                "required_fields",
                "field_labels",
                "content_alignment",
                "config_version",
            ).first()
            if previous and self._card_affecting_config_changed(previous):
                self.config_version = previous.config_version + 1
        if self.is_active:
            # Set all other templates in this workspace to inactive
            BusinessCardTemplate.objects.filter(
                workspace=self.workspace, 
                is_active=True
            ).exclude(id=self.id).update(is_active=False)
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.name} ({self.workspace.name})"
