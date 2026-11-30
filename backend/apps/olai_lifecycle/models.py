"""Olai lifecycle signals and per-user email send records."""

import uuid

from django.conf import settings
from django.db import models


class ProductSignal(models.Model):
    """One milestone per user and type. ``id`` is the unique event id sent to HubSpot."""

    SIGNUP_COMPLETED = 'signup_completed'
    ONBOARDING_STARTED = 'onboarding_started'
    ONBOARDING_CARD_STEP_DONE = 'onboarding_card_step_done'
    ONBOARDING_COMPLETED = 'onboarding_completed'
    PAYMENT_CONFIRMED = 'payment_confirmed'
    TRIAL_STARTED = 'trial_started'
    FIRST_PRODUCT_ENTRY = 'first_product_entry'
    TYPE_CHOICES = [
        (SIGNUP_COMPLETED, 'Signup completed'),
        (ONBOARDING_STARTED, 'Onboarding started'),
        (ONBOARDING_CARD_STEP_DONE, 'Onboarding card step done'),
        (ONBOARDING_COMPLETED, 'Onboarding completed'),
        (PAYMENT_CONFIRMED, 'Payment confirmed'),
        (TRIAL_STARTED, 'Trial started'),
        (FIRST_PRODUCT_ENTRY, 'First product entry'),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='olai_product_signals',
    )
    signal_type = models.CharField(max_length=40, choices=TYPE_CHOICES)
    email = models.EmailField()
    occurred_at = models.DateTimeField()
    source = models.CharField(max_length=40, blank=True, default='')
    metadata = models.JSONField(default=dict, blank=True)
    hubspot_synced_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'olai_product_signals'
        constraints = [
            models.UniqueConstraint(
                fields=['user', 'signal_type'],
                name='olai_signal_unique_user_type',
            ),
        ]

    def __str__(self):
        return f'{self.email} {self.signal_type}'


class MarketingEmailConsent(models.Model):
    """
    Legacy: choices from the retired Olai signup checkbox. Kept for existing
    rows; no longer written or used for eligibility (HubSpot's subscription
    status governs instead).
    """

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='olai_marketing_consent',
    )
    granted = models.BooleanField(default=False)
    wording_version = models.CharField(max_length=64)
    wording = models.TextField()
    source = models.CharField(max_length=40, blank=True, default='')
    recorded_at = models.DateTimeField()
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'olai_marketing_email_consents'

    def __str__(self):
        return f'{self.user_id} granted={self.granted}'


class LifecycleEmailSend(models.Model):
    """Persistent send record: at most one per user and email type."""

    WELCOME = 'welcome'
    INCOMPLETE_SIGNUP = 'incomplete_signup'
    EMAIL_TYPE_CHOICES = [
        (WELCOME, 'Welcome'),
        (INCOMPLETE_SIGNUP, 'Incomplete signup reminder'),
    ]

    PENDING = 'pending'
    DISPATCHING = 'dispatching'
    UNKNOWN = 'unknown'
    # HubSpot accepted the form submission. Delivery is HubSpot's job.
    SUBMITTED = 'submitted'
    SUPPRESSED = 'suppressed'
    FAILED = 'failed'
    STATUS_CHOICES = [
        (PENDING, 'Pending'),
        (DISPATCHING, 'Dispatching'),
        (UNKNOWN, 'Outcome unknown'),
        (SUBMITTED, 'Submitted to HubSpot'),
        (SUPPRESSED, 'Suppressed'),
        (FAILED, 'Failed'),
    ]
    TERMINAL_STATUSES = frozenset({SUBMITTED, SUPPRESSED, FAILED})

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='olai_lifecycle_emails',
    )
    email_type = models.CharField(max_length=32, choices=EMAIL_TYPE_CHOICES)
    status = models.CharField(max_length=16, choices=STATUS_CHOICES, default=PENDING)
    reason = models.CharField(max_length=64, blank=True, default='')
    resume_step = models.CharField(max_length=32, blank=True, default='')
    resume_url = models.URLField(max_length=500, blank=True, default='')
    dispatch_id = models.UUIDField(null=True, blank=True)
    dispatched_at = models.DateTimeField(null=True, blank=True)
    attempts = models.PositiveSmallIntegerField(default=0)
    last_error = models.TextField(blank=True, default='')
    next_attempt_at = models.DateTimeField(null=True, blank=True)
    submitted_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'olai_lifecycle_email_sends'
        constraints = [
            models.UniqueConstraint(
                fields=['user', 'email_type'],
                name='olai_email_send_unique_user_type',
            ),
        ]
        indexes = [
            models.Index(fields=['status', 'next_attempt_at'], name='olai_send_due_idx'),
        ]

    def __str__(self):
        return f'{self.user_id} {self.email_type} {self.status}'
