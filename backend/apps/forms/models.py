import uuid
from django.db import models


class FormStatus(models.TextChoices):
    DRAFT = 'draft', 'Draft'
    PUBLISHED = 'published', 'Published'


class FormModule(models.TextChoices):
    LEADS = 'leads', 'Leads'
    EVENTS = 'events', 'Events'
    DEMO_BOOKINGS = 'demo_bookings', 'Demo Bookings'
    CONTACTS = 'contacts', 'Contacts'


class Form(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        'workspaces.Workspace',
        on_delete=models.CASCADE,
        related_name='forms',
    )
    name = models.CharField(max_length=200)
    description = models.TextField(blank=True, default='')
    status = models.CharField(
        max_length=20,
        choices=FormStatus.choices,
        default=FormStatus.DRAFT,
    )
    module = models.CharField(
        max_length=30,
        choices=FormModule.choices,
        default=FormModule.LEADS,
    )
    # List of field definition objects:
    # [{ "id":"f1","type":"text","label":"Full Name","required":true,
    #    "placeholder":"","help_text":"","options":[],
    #    "business_email_only": false }]  # email fields only
    # Supported types: text, email, phone, number, dropdown, multiselect,
    #                  checkbox, radio, textarea, date, rating, divider, heading
    fields = models.JSONField(default=list, blank=True)

    # Form-level display settings
    # { "submit_text":"Submit","post_submit_action":"thank_you","success_message":"Thank you!","redirect_url":"","redirect_target":"same_tab" }
    settings = models.JSONField(default=dict, blank=True)

    # Maps form field ids to Lead model fields
    # { "f1":"first_name","f2":"email","f3":"company","f4":"job_title","f5":"phone" }
    lead_mapping = models.JSONField(default=dict, blank=True)

    # Notification email settings
    # { "notify_organizer": true, "organizer_email": "", "send_auto_reply": false,
    #   "auto_reply_subject": "", "auto_reply_body": "", "reply_to_field_id": "" }
    email_settings = models.JSONField(default=dict, blank=True)

    # AI editor chat — [{ id, role, content, created_at }]
    ai_chat_history = models.JSONField(default=list, blank=True)

    view_count = models.PositiveIntegerField(default=0)
    created_by = models.ForeignKey(
        'users.User',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='created_forms',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'forms'
        ordering = ['-created_at']

    def __str__(self):
        return f'{self.name} ({self.workspace})'


class FormSubmission(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    form = models.ForeignKey(
        Form,
        on_delete=models.CASCADE,
        related_name='submissions',
    )
    event = models.ForeignKey(
        'events.Event',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='form_submissions',
    )
    # { "f1": "John", "f2": "john@co.com", "f3": "Acme" }
    data = models.JSONField(default=dict)
    converted_to_lead = models.BooleanField(default=False)
    lead = models.ForeignKey(
        'leads.Lead',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='form_submissions',
    )
    registration_status = models.CharField(
        max_length=32,
        choices=(
            ('confirmed', 'Confirmed'),
            ('awaiting_payment', 'Awaiting payment'),
            ('payment_failed', 'Payment failed'),
            ('cancelled', 'Cancelled'),
        ),
        default='confirmed',
        db_index=True,
        help_text='Gates lead conversion and attendee pass until payment succeeds.',
    )
    is_spam = models.BooleanField(default=False, db_index=True)
    attribution = models.JSONField(default=dict, blank=True)
    submitted_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'form_submissions'
        ordering = ['-submitted_at']

    def __str__(self):
        return f'Submission for {self.form.name} at {self.submitted_at}'
