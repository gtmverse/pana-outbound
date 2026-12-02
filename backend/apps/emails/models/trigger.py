import uuid
from django.db import models
from .template import EmailTemplate


class EmailTrigger(models.Model):
    """Automation trigger for sending email templates."""
    
    TRIGGER_TYPE_CHOICES = [
        # Lead triggers
        ('lead_created', 'Lead Created'),
        ('lead_created_internal', 'Lead Captured — Internal Team Notification'),
        ('lead_status_change', 'Lead Status Changed'),
        ('lead_assigned', 'Lead Assigned'),
    ]
    
    # Map trigger types to their categories
    TRIGGER_CATEGORY_MAP = {
        'lead_created': 'lead',
        'lead_created_internal': 'lead',
        'lead_status_change': 'lead',
        'lead_assigned': 'lead',
    }
    
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    template = models.ForeignKey(
        EmailTemplate,
        on_delete=models.CASCADE,
        related_name='triggers'
    )
    trigger_type = models.CharField(max_length=50, choices=TRIGGER_TYPE_CHOICES)
    
    # Optional conditions for when to trigger (e.g., specific status values)
    conditions = models.JSONField(
        default=dict,
        blank=True,
        help_text="Optional conditions for triggering (e.g., {'status': 'qualified'})"
    )
    
    # Delay in minutes before sending (0 = immediate)
    delay_minutes = models.IntegerField(
        default=0,
        help_text="Delay in minutes before sending the email"
    )
    
    is_enabled = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    
    class Meta:
        db_table = 'email_triggers'
        ordering = ['trigger_type']
        # One trigger type per template
        unique_together = [['template', 'trigger_type']]
    
    def __str__(self):
        return f"{self.get_trigger_type_display()} -> {self.template.name}"
    
    @classmethod
    def get_triggers_for_category(cls, category):
        """Get available trigger types for a given category."""
        return [
            {'value': k, 'label': dict(cls.TRIGGER_TYPE_CHOICES)[k]}
            for k, v in cls.TRIGGER_CATEGORY_MAP.items()
            if v == category
        ]
    
    @classmethod
    def get_default_content(cls, trigger_type):
        """Get default subject and body content for a trigger type."""
        defaults = {
            'lead_created': {
                'subject': "Welcome, {lead_name}! Let's connect 👋",
                'body_html': '''<h1>Welcome!</h1>
<p>Hi {lead_name},</p>
<p>Thank you for your interest in <strong>{company_name}</strong>! We're excited to connect with you.</p>

<p>I noticed you came to us via {lead_source}. I'd love to learn more about your needs and how we can help you achieve your goals.</p>

<p>Would you be available for a quick call this week? Just reply to this email with a time that works for you.</p>

<p>Looking forward to speaking with you!</p>

<p>Best regards,<br>
{assigned_to}<br>
{company_name}</p>''',
            },
            'lead_created_internal': {
                'subject': "New lead captured: {lead_name} ({lead_company})",
                'body_html': '''<h1>New lead captured</h1>
<p>Hi team,</p>
<p>A new lead was just captured in <strong>{workspace_name}</strong>.</p>

<table cellpadding="6" cellspacing="0" style="border-collapse: collapse; margin: 16px 0;">
  <tr><td><strong>Name:</strong></td><td>{lead_name}</td></tr>
  <tr><td><strong>Email:</strong></td><td>{lead_email}</td></tr>
  <tr><td><strong>Company:</strong></td><td>{lead_company}</td></tr>
  <tr><td><strong>Source:</strong></td><td>{lead_source}</td></tr>
  <tr><td><strong>Captured by:</strong></td><td>{team_member_name}</td></tr>
  <tr><td><strong>Assigned to:</strong></td><td>{assigned_to_name}</td></tr>
</table>

<p><a href="{lead_url}">Open lead in dashboard →</a></p>

<p style="color:#64748b;font-size:13px;">You're receiving this because you're an admin, the capturer, the assignee, or on the CC list for this workspace.</p>''',
                'body_text': '''New lead captured in {workspace_name}

Name: {lead_name}
Email: {lead_email}
Company: {lead_company}
Source: {lead_source}
Captured by: {team_member_name}
Assigned to: {assigned_to_name}

Open in dashboard: {lead_url}
''',
            },
            'lead_status_change': {
                'subject': "Update on your inquiry with {company_name}",
                'body_html': '''<h1>Status Update</h1>
<p>Hi {lead_name},</p>
<p>I wanted to give you a quick update regarding your inquiry with <strong>{company_name}</strong>.</p>

<p>Your current status is: <strong>{lead_status}</strong></p>

<p>If you have any questions or would like to discuss next steps, please don't hesitate to reach out.</p>

<p>Best regards,<br>
{assigned_to}<br>
{company_name}</p>''',
            },
            'lead_assigned': {
                'subject': "Your inquiry has been assigned to a team member",
                'body_html': '''<h1>We're Here to Help! 👋</h1>
<p>Hi {lead_name},</p>
<p>Thank you for your interest in <strong>{company_name}</strong>!</p>

<p>We wanted to let you know that your inquiry has been assigned to one of our team members who will be reaching out to you shortly.</p>

<div style="background-color: #f3f4f6; padding: 20px; border-radius: 8px; margin: 20px 0;">
    <h3>What's Next?</h3>
    <p>Our team will contact you soon to discuss your needs and answer any questions you may have.</p>
    <p>In the meantime, feel free to reach out if you need immediate assistance.</p>
</div>

<p>We look forward to working with you!</p>

<p>Best regards,<br>
{assigned_to}<br>
{company_name}</p>''',
            },
        }
        
        return defaults.get(trigger_type, {
            'subject': 'New email notification',
            'body_html': '<p>Your custom email content here.</p>',
        })
