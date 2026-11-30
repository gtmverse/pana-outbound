import uuid
from django.db import models
from .template import EmailTemplate


class EmailTrigger(models.Model):
    """Automation trigger for sending email templates."""
    
    TRIGGER_TYPE_CHOICES = [
        # Event triggers
        ('event_registration', 'Event Registration'),
        ('event_reminder_24h', 'Event Reminder (24h before)'),
        ('event_reminder_1h', 'Event Reminder (1h before)'),
        ('event_followup', 'Event Follow-up'),
        # Lead triggers
        ('lead_created', 'Lead Created'),
        ('lead_created_internal', 'Lead Captured — Internal Team Notification'),
        ('lead_status_change', 'Lead Status Changed'),
        ('lead_assigned', 'Lead Assigned'),
    ]
    
    # Map trigger types to their categories
    TRIGGER_CATEGORY_MAP = {
        'event_registration': 'event',
        'event_reminder_24h': 'event',
        'event_reminder_1h': 'event',
        'event_followup': 'event',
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
            'event_registration': {
                'subject': "You're registered for {event_name}! 🎉",
                'body_html': '''<h1>Registration Confirmed!</h1>
<p>Hi {attendee_name},</p>
<p>Thank you for registering for <strong>{event_name}</strong>! We're excited to have you join us.</p>

<div style="background-color: #f3f4f6; padding: 20px; border-radius: 8px; margin: 20px 0;">
    <h3>Event Details</h3>
    <p><strong>📅 Date:</strong> {event_date}</p>
    <p><strong>⏰ Time:</strong> {event_time}</p>
    <p><strong>📍 Location:</strong> {event_location}</p>
</div>

<p>{event_description}</p>

{badge_pass_html}

<p>We look forward to seeing you there!</p>

<p>Best regards,<br>
{sender_name}<br>
{company_name}</p>''',
            },
            'event_reminder_24h': {
                'subject': "Reminder: {event_name} is tomorrow! ⏰",
                'body_html': '''<h1>Event Reminder</h1>
<p>Hi {attendee_name},</p>
<p>Just a friendly reminder that <strong>{event_name}</strong> is happening tomorrow!</p>

<div style="background-color: #f3f4f6; padding: 20px; border-radius: 8px; margin: 20px 0;">
    <h3>Event Details</h3>
    <p><strong>📅 Date:</strong> {event_date}</p>
    <p><strong>⏰ Time:</strong> {event_time}</p>
    <p><strong>📍 Location:</strong> {event_location}</p>
</div>

<p>Don't forget to mark your calendar!</p>

<p>See you soon,<br>
{sender_name}<br>
{company_name}</p>''',
            },
            'event_reminder_1h': {
                'subject': "{event_name} starts in 1 hour! 🕐",
                'body_html': '''<h1>Event Starting Soon!</h1>
<p>Hi {attendee_name},</p>
<p><strong>{event_name}</strong> is starting in just 1 hour!</p>

<div style="background-color: #fef3c7; padding: 20px; border-radius: 8px; margin: 20px 0;">
    <h3>⏰ Event Details</h3>
    <p><strong>Time:</strong> {event_time}</p>
    <p><strong>Location:</strong> {event_location}</p>
</div>

<p>We're excited to see you there!</p>

<p>Best regards,<br>
{sender_name}<br>
{company_name}</p>''',
            },
            'event_followup': {
                'subject': "Thank you for attending {event_name}! 🙏",
                'body_html': '''<h1>Thank You!</h1>
<p>Hi {attendee_name},</p>
<p>Thank you for attending <strong>{event_name}</strong>! We hope you had a great experience.</p>

<p>We'd love to hear your feedback about the event. Your input helps us improve and create even better experiences in the future.</p>

<p>Stay tuned for more upcoming events and opportunities!</p>

<p>Best regards,<br>
{sender_name}<br>
{company_name}</p>''',
            },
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
  <tr><td><strong>Event:</strong></td><td>{event_name}</td></tr>
  <tr><td><strong>Captured by:</strong></td><td>{team_member_name}</td></tr>
  <tr><td><strong>Assigned to:</strong></td><td>{assigned_to_name}</td></tr>
</table>

<p><a href="{lead_url}">Open lead in dashboard →</a></p>

<p style="color:#64748b;font-size:13px;">You're receiving this because you're an admin, the event owner, the capturer, the assignee, or on the CC list for this workspace.</p>''',
                'body_text': '''New lead captured in {workspace_name}

Name: {lead_name}
Email: {lead_email}
Company: {lead_company}
Source: {lead_source}
Event: {event_name}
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
