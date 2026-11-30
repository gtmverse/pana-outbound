import uuid
from django.db import models
from django.conf import settings

class Workspace(models.Model):
    """Workspace/Company model."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=255)
    domain = models.CharField(max_length=255, blank=True, null=True)
    slug = models.SlugField(unique=True, blank=True, null=True)
    subdomain_enabled = models.BooleanField(
        default=False,
        help_text="When enabled, public share URLs use https://{slug}.PUBLIC_BASE_DOMAIN",
    )
    is_whatsapp_enabled = models.BooleanField(
        default=True,
        help_text="Master toggle to enable/disable all WhatsApp features for this workspace.",
    )
    logo = models.ForeignKey(
        'attachments.Attachment',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='workspace_logo'
    )
    
    # Workspace-level currency (used for expenses, budgets, etc.). Only admins can change.
    currency = models.CharField(max_length=3, default='USD')

    # Branding: hex color e.g. #2563EB (PDFs, emails, UI).
    accent_color = models.CharField(max_length=7, blank=True, null=True)

    # Apollo People Enrichment reveal flags (credit-consuming).
    # Email waterfall on by default; phone off (async + higher credit cost).
    apollo_reveal_personal_emails = models.BooleanField(
        default=True,
        help_text="Pass reveal_personal_emails to Apollo People Match (email waterfall).",
    )
    apollo_reveal_phone_number = models.BooleanField(
        default=False,
        help_text="Pass reveal_phone_number to Apollo People Match (requires webhook).",
    )

    # Ownership
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name='created_workspaces'
    )
    
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    metadata = models.JSONField(default=dict, blank=True)

    # Domain signup / access requests (see WorkspaceAccessRequest)
    auto_approve_domain_access_requests = models.BooleanField(default=False)
    domain_access_notify_scope = models.CharField(
        max_length=32,
        choices=[
            ("owner_only", "Owner only"),
            ("all_admins", "All workspace admins"),
        ],
        default="owner_only",
    )

    # Billing (synced via Stripe and/or RevenueCat webhooks)
    BILLING_SOURCE_STRIPE = 'stripe'
    BILLING_SOURCE_REVENUECAT = 'revenuecat'
    BILLING_SOURCE_CHOICES = [
        ('', 'None'),
        (BILLING_SOURCE_STRIPE, 'Stripe'),
        (BILLING_SOURCE_REVENUECAT, 'RevenueCat'),
    ]
    billing_source = models.CharField(
        max_length=32,
        blank=True,
        default='',
        choices=BILLING_SOURCE_CHOICES,
        help_text='Which system currently owns subscription state for this workspace.',
    )
    stripe_customer_id = models.CharField(max_length=128, blank=True, default='')
    stripe_subscription_id = models.CharField(max_length=128, blank=True, default='')
    billing_price_id = models.CharField(max_length=255, blank=True, default='')
    billing_currency = models.CharField(max_length=8, blank=True, default='')
    # Canonical plan identity for entitlements (e.g. team_business, individual_pro, free)
    plan_tier = models.CharField(max_length=64, blank=True, default='free')
    plan_segment = models.CharField(max_length=32, blank=True, default='individual')
    subscription_status = models.CharField(max_length=32, blank=True, default='')
    subscription_trial_end = models.DateTimeField(null=True, blank=True)
    subscription_current_period_end = models.DateTimeField(null=True, blank=True)
    subscription_auto_renew = models.BooleanField(default=True)
    revenuecat_app_user_id = models.CharField(max_length=128, blank=True, default='')

    deletion_scheduled_at = models.DateTimeField(null=True, blank=True)
    deletion_cancel_token = models.CharField(max_length=64, null=True, blank=True)

    class Meta:
        db_table = 'workspaces'
        ordering = ['-created_at']

    def __str__(self):
        return self.name
