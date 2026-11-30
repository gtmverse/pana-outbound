"""
Management command to seed default email templates for all workspaces.
"""
from django.core.management.base import BaseCommand
from apps.emails.models import EmailTemplate, EmailTrigger
from apps.emails.services.defaults import (
    EVENT_REGISTRATION_TEMPLATE_NAME,
    default_event_registration_template_fields,
    ensure_internal_lead_notification_template,
)
from apps.workspaces.models import Workspace


class Command(BaseCommand):
    help = 'Seed default email templates for all workspaces'

    def add_arguments(self, parser):
        parser.add_argument(
            '--workspace',
            type=str,
            help='Specific workspace ID to seed templates for',
        )

    def handle(self, *args, **options):
        workspace_id = options.get('workspace')
        
        if workspace_id:
            workspaces = Workspace.objects.filter(id=workspace_id)
            if not workspaces.exists():
                self.stdout.write(self.style.ERROR(f'Workspace {workspace_id} not found'))
                return
        else:
            workspaces = Workspace.objects.all()
        
        for workspace in workspaces:
            self.stdout.write(f'Seeding templates for workspace: {workspace.name}')
            self.create_event_templates(workspace)
            self.create_lead_templates(workspace)
            _, created = ensure_internal_lead_notification_template(workspace)
            if created:
                self.stdout.write('  Created: Internal lead notification trigger')
        
        self.stdout.write(self.style.SUCCESS('Successfully seeded email templates'))

    def create_event_templates(self, workspace):
        """Create default event email templates."""
        
        # Event Registration Confirmation
        template, created = EmailTemplate.objects.update_or_create(
            workspace=workspace,
            name=EVENT_REGISTRATION_TEMPLATE_NAME,
            defaults=default_event_registration_template_fields(),
        )
        
        if created:
            # Add trigger for event registration
            EmailTrigger.objects.create(
                template=template,
                trigger_type='event_registration',
                delay_minutes=0,
                is_enabled=True
            )
            self.stdout.write(f'  Created: {template.name}')
        
        # Event Reminder (24h before)
        template, created = EmailTemplate.objects.update_or_create(
            workspace=workspace,
            name='Event Reminder (24 Hours)',
            defaults={
                'category': 'event',
                'subject': 'Reminder: Joining us tomorrow for {event_name}?',
                'body_html': '''
<!DOCTYPE html>
<html>
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap" rel="stylesheet">
</head>
<body style="font-family: 'Inter', -apple-system, sans-serif; margin: 0; padding: 0; background-color: #f4f4f5; color: #1e293b; line-height: 1.5;">
    <table width="100%" cellpadding="0" cellspacing="0" style="background-color: #f4f4f5; padding: 48px 20px;">
        <tr>
            <td align="center">
                <!-- Top Logo -->
                <div style="margin-bottom: 32px; text-align: center;">
                    <span style="font-weight: 700; color: #006aff; font-size: 24px; letter-spacing: -0.02em;">{company_name}</span>
                </div>

                <!-- Main Content Box -->
                <table width="100%" max-width="600" cellpadding="0" cellspacing="0" style="background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; box-shadow: 0 1px 3px rgba(0,0,0,0.05);">
                    <tr>
                        <td style="padding: 48px 40px; text-align: left;">
                            <h1 style="margin: 0 0 24px 0; color: #0f172a; font-size: 24px; font-weight: 700; text-align: center;">Event Tomorrow!</h1>
                            
                            <p style="margin: 0 0 20px 0; font-size: 16px;">Hello <strong>{attendee_name}</strong>,</p>
                            
                            <p style="margin: 0 0 24px 0; font-size: 16px;">Just a friendly reminder that <strong>{event_name}</strong> is happening tomorrow. We can't wait to see you!</p>
                            
                            <!-- Detail Card -->
                            <div style="background-color: #f8fafc; border-radius: 12px; padding: 24px; margin-bottom: 24px;">
                                <div style="margin-bottom: 12px; font-size: 15px;"><strong>📅 Date:</strong> {event_date}</div>
                                <div style="margin-bottom: 12px; font-size: 15px;"><strong>⏰ Time:</strong> {event_time}</div>
                                <div style="font-size: 15px;"><strong>📍 Location:</strong> {event_location}</div>
                            </div>
                            
                            <div style="text-align: center; margin-bottom: 32px;">
                                <a href="#" style="display: inline-block; padding: 14px 32px; background-color: #006aff; color: #ffffff; text-decoration: none; font-weight: 600; font-size: 16px; border-radius: 8px;">
                                    Add to Calendar
                                </a>
                            </div>
                            
                            <p style="margin: 0; font-size: 15px; color: #64748b;">Please reach out if you have any questions before the event.</p>
                            
                            <div style="margin-top: 40px; border-top: 1px solid #f1f5f9; padding-top: 24px; color: #64748b; font-size: 15px;">
                                Regards,<br>
                                <strong>The {company_name} Team</strong>
                            </div>
                        </td>
                    </tr>
                </table>

                <!-- Bottom Footer -->
                <div style="margin-top: 32px; text-align: center;">
                    <div style="margin-bottom: 16px; font-weight: 700; color: #94a3b8; font-size: 18px;">{company_name}</div>
                    
                    <!-- Social Links -->
                    <div style="margin-bottom: 16px;">
                        <a href="#" style="text-decoration: none; margin: 0 8px;"><img src="https://cdn-icons-png.flaticon.com/512/124/124010.png" width="18" height="18" alt="FB"></a>
                        <a href="#" style="text-decoration: none; margin: 0 8px;"><img src="https://cdn-icons-png.flaticon.com/512/124/124021.png" width="18" height="18" alt="TW"></a>
                        <a href="#" style="text-decoration: none; margin: 0 8px;"><img src="https://cdn-icons-png.flaticon.com/512/174/174857.png" width="18" height="18" alt="LI"></a>
                    </div>

                    <p style="margin: 0; color: #94a3b8; font-size: 12px; line-height: 1.6;">
                        123 Business Street, City, State 12345<br>
                        &copy; 2026 {company_name}. All rights reserved.
                    </p>
                    <div style="margin-top: 12px;">
                        <a href="#" style="color: #006aff; text-decoration: none; font-size: 12px; font-weight: 500;">Unsubscribe</a>
                        <span style="color: #cbd5e1; margin: 0 8px;">|</span>
                        <a href="#" style="color: #006aff; text-decoration: none; font-size: 12px; font-weight: 500;">Privacy Policy</a>
                    </div>
                </div>
            </td>
        </tr>
    </table>
</body>
</html>
''',
                'body_text': '''
We'll See You Tomorrow

Hello {attendee_name},

This is a friendly reminder that {event_name} is taking place tomorrow. We are excited to have you join us.

Event Details:
- Date: {event_date}
- Time: {event_time}
- Location: {event_location}

Please ensure you have marked this in your calendar.

See you soon,
{sender_name}
{company_name}
''',
                'variables': EmailTemplate.get_variables_for_category('event'),
                'is_default': True,
                'is_active': True,
            }
        )
        
        if created:
            EmailTrigger.objects.create(
                template=template,
                trigger_type='event_reminder_24h',
                delay_minutes=0,
                is_enabled=True
            )
            self.stdout.write(f'  Created: {template.name}')
        
        # Event Follow-up
        template, created = EmailTemplate.objects.update_or_create(
            workspace=workspace,
            name='Event Follow-up',
            defaults={
                'category': 'event',
                'subject': 'Thank you for attending {event_name}',
                'body_html': '''
<!DOCTYPE html>
<html>
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap" rel="stylesheet">
</head>
<body style="font-family: 'Inter', -apple-system, sans-serif; margin: 0; padding: 0; background-color: #f4f4f5; color: #1e293b; line-height: 1.5;">
    <table width="100%" cellpadding="0" cellspacing="0" style="background-color: #f4f4f5; padding: 48px 20px;">
        <tr>
            <td align="center">
                <!-- Top Logo -->
                <div style="margin-bottom: 32px; text-align: center;">
                    <span style="font-weight: 700; color: #006aff; font-size: 24px; letter-spacing: -0.02em;">{company_name}</span>
                </div>

                <!-- Main Content Box -->
                <table width="100%" max-width="600" cellpadding="0" cellspacing="0" style="background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; box-shadow: 0 1px 3px rgba(0,0,0,0.05);">
                    <tr>
                        <td style="padding: 48px 40px; text-align: left;">
                            <h1 style="margin: 0 0 24px 0; color: #0f172a; font-size: 24px; font-weight: 700; text-align: center;">Thank You!</h1>
                            
                            <p style="margin: 0 0 20px 0; font-size: 16px;">Hello <strong>{attendee_name}</strong>,</p>
                            
                            <p style="margin: 0 0 24px 0; font-size: 16px;">It was a pleasure having you at <strong>{event_name}</strong>. We hope you had an incredible experience.</p>
                            
                            <p style="margin: 0 0 24px 0; font-size: 16px; line-height: 1.6;">Your feedback is essential to us. We would appreciate it if you could take a moment to share your thoughts on the event and how we can continue to improve.</p>
                            
                            <div style="text-align: center; margin-bottom: 32px;">
                                <a href="#" style="display: inline-block; padding: 14px 32px; background-color: #006aff; color: #ffffff; text-decoration: none; font-weight: 600; font-size: 16px; border-radius: 8px;">
                                    Share Your Feedback
                                </a>
                            </div>
                            
                            <p style="margin: 0; font-size: 15px; color: #64748b;">Stay tuned for more upcoming events and insights!</p>
                            
                            <div style="margin-top: 40px; border-top: 1px solid #f1f5f9; padding-top: 24px; color: #64748b; font-size: 15px;">
                                Regards,<br>
                                <strong>The {company_name} Team</strong>
                            </div>
                        </td>
                    </tr>
                </table>

                <!-- Bottom Footer -->
                <div style="margin-top: 32px; text-align: center;">
                    <div style="margin-bottom: 16px; font-weight: 700; color: #94a3b8; font-size: 18px;">{company_name}</div>
                    
                    <!-- Social Links -->
                    <div style="margin-bottom: 16px;">
                        <a href="#" style="text-decoration: none; margin: 0 8px;"><img src="https://cdn-icons-png.flaticon.com/512/124/124010.png" width="18" height="18" alt="FB"></a>
                        <a href="#" style="text-decoration: none; margin: 0 8px;"><img src="https://cdn-icons-png.flaticon.com/512/124/124021.png" width="18" height="18" alt="TW"></a>
                        <a href="#" style="text-decoration: none; margin: 0 8px;"><img src="https://cdn-icons-png.flaticon.com/512/174/174857.png" width="18" height="18" alt="LI"></a>
                    </div>

                    <p style="margin: 0; color: #94a3b8; font-size: 12px; line-height: 1.6;">
                        123 Business Street, City, State 12345<br>
                        &copy; 2026 {company_name}. All rights reserved.
                    </p>
                    <div style="margin-top: 12px;">
                        <a href="#" style="color: #006aff; text-decoration: none; font-size: 12px; font-weight: 500;">Unsubscribe</a>
                        <span style="color: #cbd5e1; margin: 0 8px;">|</span>
                        <a href="#" style="color: #006aff; text-decoration: none; font-size: 12px; font-weight: 500;">Privacy Policy</a>
                    </div>
                </div>
            </td>
        </tr>
    </table>
</body>
</html>
''',
                'body_text': '''
Thank You for Joining Us

Hello {attendee_name},

It was a pleasure having you at {event_name}. We hope the experience was valuable and inspiring for you.

Your feedback is essential to us. We would appreciate it if you could take a moment to share your thoughts on the event.

Stay tuned for more upcoming events and insights from our team.

Best regards,
{sender_name}
{company_name}
''',
                'variables': EmailTemplate.get_variables_for_category('event'),
                'is_default': True,
                'is_active': True,
            }
        )
        
        if created:
            EmailTrigger.objects.create(
                template=template,
                trigger_type='event_followup',
                delay_minutes=60,  # Send 1 hour after event
                is_enabled=True
            )
            self.stdout.write(f'  Created: {template.name}')

    def create_lead_templates(self, workspace):
        """Create default lead email templates."""
        
        # Lead Welcome Email
        template, created = EmailTemplate.objects.update_or_create(
            workspace=workspace,
            name='New Lead Welcome',
            defaults={
                'category': 'lead',
                'subject': 'Welcome to {company_name} | Let\'s connect',
                'body_html': '''
<!DOCTYPE html>
<html>
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap" rel="stylesheet">
</head>
<body style="font-family: 'Inter', -apple-system, sans-serif; margin: 0; padding: 0; background-color: #f4f4f5; color: #1e293b; line-height: 1.5;">
    <table width="100%" cellpadding="0" cellspacing="0" style="background-color: #f4f4f5; padding: 48px 20px;">
        <tr>
            <td align="center">
                <!-- Top Logo -->
                <div style="margin-bottom: 32px; text-align: center;">
                    <span style="font-weight: 700; color: #006aff; font-size: 24px; letter-spacing: -0.02em;">{company_name}</span>
                </div>

                <!-- Main Content Box -->
                <table width="100%" max-width="600" cellpadding="0" cellspacing="0" style="background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; box-shadow: 0 1px 3px rgba(0,0,0,0.05);">
                    <tr>
                        <td style="padding: 48px 40px; text-align: left;">
                            <h1 style="margin: 0 0 24px 0; color: #0f172a; font-size: 24px; font-weight: 700; text-align: center;">Welcome!</h1>
                            
                            <p style="margin: 0 0 20px 0; font-size: 16px;">Hello <strong>{lead_name}</strong>,</p>
                            
                            <p style="margin: 0 0 24px 0; font-size: 16px;">It's a pleasure to connect with you. Thank you for your interest in <strong>{company_name}</strong>. We've received your query via {lead_source}.</p>
                            
                            <p style="margin: 0 0 32px 0; font-size: 16px; line-height: 1.6;">We'd love to learn more about how we can help. Are you available for a brief conversation this week? Please let us know a time that works best for you.</p>
                            
                            <div style="text-align: center; margin-bottom: 32px;">
                                <a href="#" style="display: inline-block; padding: 14px 32px; background-color: #006aff; color: #ffffff; text-decoration: none; font-weight: 600; font-size: 16px; border-radius: 8px;">
                                    Schedule a Call
                                </a>
                            </div>
                            
                            <p style="margin: 0; font-size: 15px; color: #64748b;">Looking forward to speaking with you!</p>
                            
                            <div style="margin-top: 40px; border-top: 1px solid #f1f5f9; padding-top: 24px; color: #64748b; font-size: 15px;">
                                Regards,<br>
                                <strong>The {company_name} Team</strong>
                            </div>
                        </td>
                    </tr>
                </table>

                <!-- Bottom Footer -->
                <div style="margin-top: 32px; text-align: center;">
                    <div style="margin-bottom: 16px; font-weight: 700; color: #94a3b8; font-size: 18px;">{company_name}</div>
                    
                    <!-- Social Links -->
                    <div style="margin-bottom: 16px;">
                        <a href="#" style="text-decoration: none; margin: 0 8px;"><img src="https://cdn-icons-png.flaticon.com/512/124/124010.png" width="18" height="18" alt="FB"></a>
                        <a href="#" style="text-decoration: none; margin: 0 8px;"><img src="https://cdn-icons-png.flaticon.com/512/124/124021.png" width="18" height="18" alt="TW"></a>
                        <a href="#" style="text-decoration: none; margin: 0 8px;"><img src="https://cdn-icons-png.flaticon.com/512/174/174857.png" width="18" height="18" alt="LI"></a>
                    </div>

                    <p style="margin: 0; color: #94a3b8; font-size: 12px; line-height: 1.6;">
                        123 Business Street, City, State 12345<br>
                        &copy; 2026 {company_name}. All rights reserved.
                    </p>
                    <div style="margin-top: 12px;">
                        <a href="#" style="color: #006aff; text-decoration: none; font-size: 12px; font-weight: 500;">Unsubscribe</a>
                        <span style="color: #cbd5e1; margin: 0 8px;">|</span>
                        <a href="#" style="color: #006aff; text-decoration: none; font-size: 12px; font-weight: 500;">Privacy Policy</a>
                    </div>
                </div>
            </td>
        </tr>
    </table>
</body>
</html>
''',
                'body_text': '''
Thank You for Reaching Out

Hello {lead_name},

It’s a pleasure to connect with you. Thank you for your interest in {company_name}. We have received your inquiry via {lead_source} and our team is already reviewing how we can best support your goals.

We would love to learn more about your needs. Are you available for a brief conversation this week? Please let us know a time that works best for you.

Looking forward to speaking with you.

Best regards,
{assigned_to}
{company_name}
''',
                'variables': EmailTemplate.get_variables_for_category('lead'),
                'is_default': True,
                'is_active': True,
                'platform_template_id': 'lead_created',
            }
        )
        
        if created:
            EmailTrigger.objects.create(
                template=template,
                trigger_type='lead_created',
                delay_minutes=0,
                is_enabled=False  # Disabled by default - users can enable
            )
            self.stdout.write(f'  Created: {template.name}')
        
        # Lead Assigned Notification (Customer-facing)
        template, created = EmailTemplate.objects.update_or_create(
            workspace=workspace,
            name='Lead Assignment Notification',
            defaults={
                'category': 'lead',
                'subject': 'Your inquiry has been received - {company_name}',
                'body_html': '''
<!DOCTYPE html>
<html>
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap" rel="stylesheet">
</head>
<body style="font-family: 'Inter', -apple-system, sans-serif; margin: 0; padding: 0; background-color: #f4f4f5; color: #1e293b; line-height: 1.5;">
    <table width="100%" cellpadding="0" cellspacing="0" style="background-color: #f4f4f5; padding: 48px 20px;">
        <tr>
            <td align="center">
                <!-- Top Logo -->
                <div style="margin-bottom: 32px; text-align: center;">
                    <span style="font-weight: 700; color: #006aff; font-size: 24px; letter-spacing: -0.02em;">{company_name}</span>
                </div>

                <!-- Main Content Box -->
                <table width="100%" max-width="600" cellpadding="0" cellspacing="0" style="background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; box-shadow: 0 1px 3px rgba(0,0,0,0.05);">
                    <tr>
                        <td style="padding: 48px 40px; text-align: left;">
                            <h1 style="margin: 0 0 24px 0; color: #0f172a; font-size: 24px; font-weight: 700; text-align: center;">We're on it!</h1>
                            
                            <p style="margin: 0 0 20px 0; font-size: 16px;">Hello <strong>{lead_name}</strong>,</p>
                            
                            <p style="margin: 0 0 24px 0; font-size: 16px;">Thank you for reaching out to <strong>{company_name}</strong>. We've received your inquiry and a member of our team has been assigned to assist you.</p>
                            
                            <p style="margin: 0 0 24px 0; font-size: 15px; color: #64748b; line-height: 1.6;"><strong>{assigned_to}</strong> from our team will be reaching out to you shortly to discuss how we can help. You can expect to hear from us within the next 24 hours.</p>
                            
                            <div style="text-align: center; margin-bottom: 32px;">
                                <a href="#" style="display: inline-block; padding: 14px 32px; background-color: #006aff; color: #ffffff; text-decoration: none; font-weight: 600; font-size: 16px; border-radius: 8px;">
                                    Learn More About Us
                                </a>
                            </div>
                            
                            <p style="margin: 0; font-size: 15px; color: #64748b;">In the meantime, feel free to reply to this email if you have any questions.</p>
                            
                            <div style="margin-top: 40px; border-top: 1px solid #f1f5f9; padding-top: 24px; color: #64748b; font-size: 15px;">
                                Regards,<br>
                                <strong>The {company_name} Team</strong>
                            </div>
                        </td>
                    </tr>
                </table>

                <!-- Bottom Footer -->
                <div style="margin-top: 32px; text-align: center;">
                    <div style="margin-bottom: 16px; font-weight: 700; color: #94a3b8; font-size: 18px;">{company_name}</div>
                    
                    <!-- Social Links -->
                    <div style="margin-bottom: 16px;">
                        <a href="#" style="text-decoration: none; margin: 0 8px;"><img src="https://cdn-icons-png.flaticon.com/512/124/124010.png" width="18" height="18" alt="FB"></a>
                        <a href="#" style="text-decoration: none; margin: 0 8px;"><img src="https://cdn-icons-png.flaticon.com/512/124/124021.png" width="18" height="18" alt="TW"></a>
                        <a href="#" style="text-decoration: none; margin: 0 8px;"><img src="https://cdn-icons-png.flaticon.com/512/174/174857.png" width="18" height="18" alt="LI"></a>
                    </div>

                    <p style="margin: 0; color: #94a3b8; font-size: 12px; line-height: 1.6;">
                        123 Business Street, City, State 12345<br>
                        &copy; 2026 {company_name}. All rights reserved.
                    </p>
                    <div style="margin-top: 12px;">
                        <a href="#" style="color: #006aff; text-decoration: none; font-size: 12px; font-weight: 500;">Unsubscribe</a>
                        <span style="color: #cbd5e1; margin: 0 8px;">|</span>
                        <a href="#" style="color: #006aff; text-decoration: none; font-size: 12px; font-weight: 500;">Privacy Policy</a>
                    </div>
                </div>
            </td>
        </tr>
    </table>
</body>
</html>
''',
                'body_text': '''
Your Inquiry Has Been Received

Hello {lead_name},

Thank you for reaching out to {company_name}. We've received your inquiry and a member of our team has been assigned to assist you.

{assigned_to} from our team will be reaching out to you shortly to discuss how we can help. You can expect to hear from us within the next 24 hours.

In the meantime, feel free to reply to this email if you have any questions.

Best regards,
The {company_name} Team
''',
                'variables': EmailTemplate.get_variables_for_category('lead'),
                'is_default': True,
                'is_active': True,
                'platform_template_id': 'lead_assigned',
            }
        )
        
        if created:
            EmailTrigger.objects.create(
                template=template,
                trigger_type='lead_assigned',
                delay_minutes=0,
                is_enabled=True
            )
            self.stdout.write(f'  Created: {template.name}')
