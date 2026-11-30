# event-management/backend/apps/users/models/business_card.py
import uuid

from django.conf import settings
from django.core.validators import RegexValidator
from django.db import models
from django.db.models import Q


class BusinessCard(models.Model):
    """Business card details for users."""
    
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='business_cards',
        null=True,
        blank=True
    )
    # For invited users who don't have an account yet
    invited_email = models.EmailField(null=True, blank=True)
    workspace = models.ForeignKey(
        'workspaces.Workspace',
        on_delete=models.CASCADE,
        related_name='business_cards',
        null=True,
        blank=True
    )
    template = models.ForeignKey(
        'users.BusinessCardTemplate',
        on_delete=models.SET_NULL,
        related_name='instances',
        null=True,
        blank=True
    )

    # Last template config_version applied when the user saved with template visuals (layout/colors/template).
    template_config_version = models.PositiveIntegerField(default=1)
    
    # Basic Information
    full_name = models.CharField(max_length=255)
    # Optional display label for the card (e.g. "Business") — distinct from legal name.
    card_title = models.CharField(max_length=255, blank=True)
    designation = models.CharField(max_length=255, blank=True)
    company_name = models.CharField(max_length=255, blank=True)
    location = models.CharField(max_length=500, blank=True)
    bio = models.TextField(blank=True)
    company_logo = models.CharField(max_length=500, blank=True, null=True)
    
    # Contact Information
    phone_country_code = models.CharField(max_length=10, default='+1', blank=True)
    phone_number = models.CharField(max_length=20, blank=True)
    work_email = models.EmailField()
    website = models.URLField(max_length=500, blank=True, null=True)
    address = models.TextField(blank=True, null=True)
    
    # Social Links (stored as JSON array)
    social_links = models.JSONField(default=list, blank=True)

    # Optional overrides for lead capture form (merged with template.lead_capture_config).
    lead_capture_config = models.JSONField(default=dict, blank=True)

    # On-card QR styling (module shape, ink vs accent, logo, quiet zone).
    qr_design = models.JSONField(default=dict, blank=True)

    # Custom layered design from the card designer ({canvas, brand_theme, layers}); empty uses layout_id.
    design = models.JSONField(default=dict, blank=True)

    # Optional card photo override; when empty, use linked user's profile picture (or generated initials).
    card_avatar_url = models.CharField(max_length=500, blank=True, null=True)
    
    # Visualization
    layout_id = models.CharField(max_length=50, default='template-6', blank=True)
    colors = models.JSONField(default=dict, blank=True)
    
    # Generated Image (stored in S3)
    image_url = models.CharField(max_length=500, blank=True, null=True, help_text='S3 URL of the generated business card image')
    
    # Optional short public path: /bc/{public_slug} (else /bc/{uuid}).
    public_slug = models.SlugField(
        max_length=80,
        null=True,
        blank=True,
        db_index=True,
        validators=[
            RegexValidator(
                r"^[a-z0-9]+(?:-[a-z0-9]+)*\Z",
                "Use lowercase letters, numbers, and single hyphens between words.",
            ),
        ],
        help_text="Optional. Public URL slug — https://your-app/bc/your-slug",
    )

    # One default card per member in a workspace. Used on the home and share surfaces.
    is_default = models.BooleanField(default=False)

    # Metadata
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    
    class Meta:
        db_table = 'business_cards'
        ordering = ['-created_at']
        constraints = [
            models.UniqueConstraint(
                fields=["public_slug"],
                condition=Q(public_slug__isnull=False) & ~Q(public_slug=""),
                name="unique_business_card_public_slug_when_set",
            ),
            models.UniqueConstraint(
                fields=["user", "workspace"],
                condition=Q(is_default=True),
                name="unique_default_business_card_per_user_workspace",
            ),
        ]
    
    def __str__(self):
        return f"{self.full_name} - {self.designation} ({self.workspace.name if self.workspace else 'No Workspace'})"


class SocialLinkType(models.TextChoices):
    """Predefined social link types."""
    LINKEDIN = 'linkedin', 'LinkedIn'
    TWITTER = 'twitter', 'Twitter'
    FACEBOOK = 'facebook', 'Facebook'
    INSTAGRAM = 'instagram', 'Instagram'
    GITHUB = 'github', 'GitHub'
    WEBSITE = 'website', 'Website'
    OTHER = 'other', 'Other'

