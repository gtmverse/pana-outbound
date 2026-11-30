import uuid
from django.db import models
from django.conf import settings
from apps.workspaces.models import Workspace


class EmailTemplate(models.Model):
    """Email template model for workspace-specific email content."""
    
    CATEGORY_CHOICES = [
        ('event', 'Event'),
        ('lead', 'Lead'),
        ('general', 'General'),
    ]
    
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        Workspace,
        on_delete=models.CASCADE,
        related_name='email_templates'
    )
    name = models.CharField(max_length=255)
    category = models.CharField(max_length=50, choices=CATEGORY_CHOICES, default='general')
    subject = models.CharField(max_length=500)
    body_html = models.TextField(help_text="HTML content of the email")
    body_text = models.TextField(blank=True, help_text="Plain text version of the email")
    
    # Available variables for this template category
    variables = models.JSONField(
        default=list,
        blank=True,
        help_text="List of available placeholder variables"
    )
    
    is_active = models.BooleanField(default=True)
    is_default = models.BooleanField(
        default=False,
        help_text="Whether this is a system default template"
    )
    platform_template_id = models.CharField(
        max_length=64,
        blank=True,
        default='',
        help_text="When set, body is rendered from a React Email platform template (e.g. lead_created)",
    )
    
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='created_email_templates'
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    
    class Meta:
        db_table = 'email_templates'
        ordering = ['-created_at']
        unique_together = [['workspace', 'name']]
    
    def __str__(self):
        return f"{self.name} ({self.category})"
    
    @classmethod
    def get_variables_for_category(cls, category):
        """Get available variables for a given category."""
        general_vars = [
            {'key': 'workspace_name', 'label': 'Workspace Name', 'description': 'Name of the workspace'},
            {'key': 'sender_name', 'label': 'Sender Name', 'description': 'Name of the person sending'},
            {'key': 'sender_email', 'label': 'Sender Email', 'description': 'Email of the sender'},
            {'key': 'company_name', 'label': 'Company Name', 'description': 'Company name'},
        ]
        
        category_vars = {
            'event': [
                {'key': 'event_name', 'label': 'Event Name', 'description': 'Name of the event'},
                {'key': 'event_date', 'label': 'Event Date', 'description': 'Date of the event'},
                {'key': 'event_time', 'label': 'Event Time', 'description': 'Time of the event'},
                {'key': 'event_location', 'label': 'Event Location', 'description': 'Location/venue of the event'},
                {'key': 'event_description', 'label': 'Event Description', 'description': 'Description of the event'},
                {'key': 'attendee_name', 'label': 'Attendee Name', 'description': 'Name of the attendee'},
                {'key': 'attendee_email', 'label': 'Attendee Email', 'description': 'Email of the attendee'},
                {
                    'key': 'badge_url',
                    'label': 'Check-in pass URL',
                    'description': 'Link to the attendee pass page (use in buttons)',
                },
                {
                    'key': 'badge_qr_url',
                    'label': 'Check-in QR image URL',
                    'description': 'Hosted PNG URL — use inside <img src="{badge_qr_url}">',
                },
                {
                    'key': 'badge_qr_html',
                    'label': 'Check-in QR image block',
                    'description': 'Ready-to-use QR <img> HTML (best for rich-text templates)',
                },
                {
                    'key': 'badge_link_html',
                    'label': 'Check-in pass link block',
                    'description': 'Button + text link to the pass (use when images may be blocked)',
                },
                {
                    'key': 'badge_pass_html',
                    'label': 'Check-in pass block',
                    'description': 'QR image + pass link fallback (recommended for registration emails)',
                },
            ],
            'lead': [
                {'key': 'lead_name', 'label': 'Lead Name', 'description': 'Name of the lead'},
                {'key': 'lead_first_name', 'label': 'Lead First Name', 'description': 'First name of the lead'},
                {'key': 'lead_last_name', 'label': 'Lead Last Name', 'description': 'Last name of the lead'},
                {'key': 'lead_email', 'label': 'Lead Email', 'description': 'Email of the lead'},
                {'key': 'lead_company', 'label': 'Lead Company', 'description': 'Company of the lead'},
                {'key': 'lead_source', 'label': 'Lead Source', 'description': 'Source of the lead'},
                {'key': 'assigned_to', 'label': 'Assigned To', 'description': 'Name of assigned sales rep'},
                {'key': 'lead_status', 'label': 'Lead Status', 'description': 'Current status of the lead'},
                {'key': 'lead_phone', 'label': 'Lead Phone', 'description': 'Phone number of the lead'},
                {'key': 'event_name', 'label': 'Event Name', 'description': 'Event the lead was captured at (if any)'},
                {'key': 'event_date', 'label': 'Event Date', 'description': 'Date of the lead’s event (if any)'},
                {'key': 'event_time', 'label': 'Event Time', 'description': 'Time of the lead’s event (if any)'},
                {'key': 'event_location', 'label': 'Event Location', 'description': 'Venue/location of the lead’s event (if any)'},
                {'key': 'team_member_name', 'label': 'Captured By (Name)', 'description': 'Team member who captured the lead (internal emails)'},
                {'key': 'team_member_email', 'label': 'Captured By (Email)', 'description': 'Email of the team member who captured the lead (internal emails)'},
                {'key': 'assigned_to_name', 'label': 'Assignee Name', 'description': 'Full name of the assigned team member (internal emails)'},
                {'key': 'assigned_to_email', 'label': 'Assignee Email', 'description': 'Email of the assigned team member (internal emails)'},
                {'key': 'lead_url', 'label': 'Lead URL', 'description': 'Link to open this lead in the dashboard (internal emails)'},
            ],
            'general': [],
        }
        
        return general_vars + category_vars.get(category, [])
