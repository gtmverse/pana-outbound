import uuid

from django.conf import settings
from django.db import models


class StripeWebhookEvent(models.Model):
    """Stores Stripe event ids so webhooks are processed at most once."""

    id = models.CharField(primary_key=True, max_length=255)
    event_type = models.CharField(max_length=128, db_index=True)
    received_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'billing_stripe_webhook_events'
        ordering = ['-received_at']


class RevenueCatWebhookEvent(models.Model):
    """Stores RevenueCat event ids so webhooks are processed at most once."""

    id = models.CharField(primary_key=True, max_length=255)
    event_type = models.CharField(max_length=128, db_index=True)
    received_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'billing_revenuecat_webhook_events'
        ordering = ['-received_at']


class WorkspaceCreditBalance(models.Model):
    """
    Cached workspace credit totals. Source of truth is CreditLedgerEntry.

    ``balance`` = ``plan_balance`` + ``purchased_balance``.
    Plan credits reset each billing period; purchased (pack) credits roll over.
    """

    workspace = models.OneToOneField(
        'workspaces.Workspace',
        on_delete=models.CASCADE,
        related_name='credit_balance',
        primary_key=True,
    )
    balance = models.DecimalField(max_digits=14, decimal_places=4, default=0)
    # Monthly allotment remaining (expires / resets each period).
    plan_balance = models.DecimalField(max_digits=14, decimal_places=4, default=0)
    # One-time pack top-ups (never expire).
    purchased_balance = models.DecimalField(max_digits=14, decimal_places=4, default=0)
    # Period key that ``plan_balance`` belongs to (see grants.period_key_for_workspace).
    plan_period_key = models.CharField(max_length=32, blank=True, default='')
    lifetime_debited = models.DecimalField(max_digits=14, decimal_places=4, default=0)
    lifetime_credited = models.DecimalField(max_digits=14, decimal_places=4, default=0)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'billing_workspace_credit_balances'

    def __str__(self):
        return (
            f'{self.workspace_id} balance={self.balance} '
            f'plan={self.plan_balance} purchased={self.purchased_balance}'
        )


class CreditLedgerEntry(models.Model):
    class Direction(models.TextChoices):
        DEBIT = 'debit', 'Debit'
        CREDIT = 'credit', 'Credit'

    class Source(models.TextChoices):
        APOLLO_PEOPLE_MATCH = 'apollo_people_match', 'Apollo people match'
        APOLLO_ORG_ENRICH = 'apollo_org_enrich', 'Apollo org enrich'
        OPENAI = 'openai', 'OpenAI'
        ANTHROPIC = 'anthropic', 'Anthropic'
        APIFY = 'apify', 'Apify'

    class RawUnit(models.TextChoices):
        CALL = 'call', 'Call'
        TOKEN = 'token', 'Token'
        COMPUTE_UNIT = 'compute_unit', 'Compute unit'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        'workspaces.Workspace',
        on_delete=models.CASCADE,
        related_name='credit_ledger_entries',
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='credit_ledger_entries',
    )
    direction = models.CharField(
        max_length=16,
        choices=Direction.choices,
        default=Direction.DEBIT,
    )
    source = models.CharField(max_length=64)
    feature = models.CharField(max_length=64, blank=True, default='')
    raw_unit = models.CharField(max_length=32, blank=True, default='')
    raw_quantity = models.DecimalField(max_digits=18, decimal_places=6, default=0)
    multiplier = models.DecimalField(max_digits=18, decimal_places=6, default=0)
    credits = models.DecimalField(max_digits=14, decimal_places=4, default=0)
    idempotency_key = models.CharField(max_length=255, unique=True)
    reference_type = models.CharField(max_length=64, blank=True, default='')
    reference_id = models.CharField(max_length=64, blank=True, default='')
    metadata = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'billing_credit_ledger_entries'
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['workspace', '-created_at'], name='credit_led_ws_created_idx'),
            models.Index(fields=['workspace', 'source'], name='credit_led_ws_source_idx'),
            models.Index(fields=['workspace', 'feature'], name='credit_led_ws_feature_idx'),
        ]

    def __str__(self):
        return f'{self.direction} {self.credits} {self.source}'


class WorkspacePlanOverride(models.Model):
    """
    Staff/CS entitlement overrides for a workspace.

    Merged on top of the Stripe-derived plan. Does not replace billing/payment.
    """

    workspace = models.OneToOneField(
        'workspaces.Workspace',
        on_delete=models.CASCADE,
        related_name='plan_override',
        primary_key=True,
    )
    enabled = models.BooleanField(default=True)
    # Optional: treat workspace as this tier instead of Stripe-derived plan_tier
    effective_plan_tier = models.CharField(max_length=64, blank=True, default='')
    # {"crm": true, "api_access": true}
    feature_overrides = models.JSONField(default=dict, blank=True)
    # {"seats": 50, "contacts": null} — null / "unlimited" = unlimited
    limit_overrides = models.JSONField(default=dict, blank=True)
    notes = models.TextField(blank=True, default='')
    expires_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='workspace_plan_overrides_updated',
    )

    class Meta:
        db_table = 'billing_workspace_plan_overrides'

    def __str__(self):
        return f'override workspace={self.workspace_id} enabled={self.enabled}'


class PlanUsageEvent(models.Model):
    """
    One counted use of a metered plan quota (e.g. a business card scan).

    Unique per (workspace, key, reference) so retries never count twice.
    Quotas count rows created in the current UTC calendar month.
    """

    KEY_CARD_SCAN = 'card_scan'
    # Olai Free trial badge scans (lifetime quota, not monthly).
    KEY_BADGE_SCAN = 'badge_scan'

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        'workspaces.Workspace',
        on_delete=models.CASCADE,
        related_name='plan_usage_events',
    )
    key = models.CharField(max_length=64)
    reference = models.CharField(max_length=128)
    metadata = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        db_table = 'billing_plan_usage_events'
        constraints = [
            models.UniqueConstraint(
                fields=['workspace', 'key', 'reference'],
                name='billing_plan_usage_event_unique_ref',
            ),
        ]
        indexes = [
            models.Index(
                fields=['workspace', 'key', 'created_at'],
                name='billing_usage_ws_key_created',
            ),
        ]

    def __str__(self):
        return f'{self.key} workspace={self.workspace_id} ref={self.reference}'
