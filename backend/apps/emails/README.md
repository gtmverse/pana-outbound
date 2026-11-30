# Email Templates System

Automated email system for triggering emails based on events and lead actions using Resend.

## Features

- **Automated Triggers**: Send emails automatically when specific actions occur
- **Template Management**: Create and manage email templates per workspace
- **Variable Substitution**: Dynamic content using placeholders like `{event_name}`, `{lead_email}`
- **Default Content**: Pre-built professional templates for common scenarios
- **Resend Integration**: Reliable email delivery using Resend API

## Email Triggers

### Event Triggers
- **event_registration**: Sent when someone registers for an event
- **event_reminder_24h**: Sent 24 hours before event starts
- **event_reminder_1h**: Sent 1 hour before event starts
- **event_followup**: Sent after event completion

### Lead Triggers
- **lead_created**: Sent when a new lead is created
- **lead_status_change**: Sent when lead status changes
- **lead_assigned**: Sent to team member when lead is assigned to them

## How It Works

### 1. Signal Handlers
Email triggers are automatically fired through Django signals:

```python
# apps/emails/signals.py
- Listens for Lead model save events
- Checks for status changes, assignments, new creations
- Triggers appropriate email templates
```

### 2. Demo Booking Conversion
When a demo booking is converted to a lead:

```python
# apps/leads/api/demo_bookings.py
- Lead is created from booking
- lead_created email is triggered
- Sent to lead's email address
```

### 3. Lead Updates
When a lead is updated:

```python
# Signal automatically detects:
- Status changes → triggers lead_status_change
- Assignment changes → triggers lead_assigned
```

## Available Variables

### Event Variables
- `{event_name}` - Name of the event
- `{event_date}` - Event date
- `{event_time}` - Event time
- `{event_location}` - Event location/venue
- `{event_description}` - Event description
- `{attendee_name}` - Attendee's name
- `{attendee_email}` - Attendee's email

### Lead Variables
- `{lead_name}` - Lead's name
- `{lead_first_name}` - Lead's first name
- `{lead_last_name}` - Lead's last name
- `{lead_email}` - Lead's email
- `{lead_company}` - Lead's company
- `{lead_source}` - Source of the lead
- `{lead_status}` - Current lead status
- `{assigned_to}` - Name of assigned team member

### General Variables
- `{workspace_name}` - Workspace name
- `{sender_name}` - Sender's name
- `{sender_email}` - Sender's email
- `{company_name}` - Company name

## API Endpoints

### Get Templates
```bash
GET /api/v1/{workspace_id}/email-templates/
GET /api/v1/{workspace_id}/email-templates/?category=event
```

### Create Template
```bash
POST /api/v1/{workspace_id}/email-templates/
{
  "name": "Event Registration Confirmation",
  "category": "event",
  "subject": "You're registered for {event_name}!",
  "body_html": "<h1>Thank you for registering!</h1>...",
  "is_active": true,
  "triggers": [
    {
      "trigger_type": "event_registration",
      "delay_minutes": 0,
      "is_enabled": true
    }
  ]
}
```

### Get Default Content
```bash
GET /api/v1/{workspace_id}/email-templates/default-content/?trigger_type=lead_created
```

### Test Email
```bash
POST /api/v1/{workspace_id}/email-templates/{template_id}/test/
{
  "to_email": "test@example.com"
}
```

## Setup

### 1. Configure Resend

Add to your `.env`:
```bash
RESEND_API_KEY=re_xxxxxxxxxxxxx
RESEND_FROM_EMAIL=no-reply@yourdomain.com
```

### 2. Seed Default Templates

Run the management command to create default templates for a workspace:
```bash
python manage.py seed_email_templates --workspace <workspace_id>
```

Or seed for all workspaces:
```bash
python manage.py seed_email_templates
```

### 3. Enable Templates

Templates must be marked as `is_active=true` to send emails. Configure triggers per template.

## Usage in Code

### Manual Trigger (Events)
```python
from apps.emails.services.trigger_service import on_event_registration

# When someone registers for an event
on_event_registration(
    event=event_instance,
    attendee={'name': 'John Doe', 'email': 'john@example.com'},
    workspace=workspace_instance
)
```

### Manual Trigger (Leads)
```python
from apps.emails.services.trigger_service import (
    on_lead_created,
    on_lead_assigned,
    on_lead_status_change
)

# New lead
on_lead_created(lead, workspace)

# Lead assigned
on_lead_assigned(lead, workspace)

# Status change
on_lead_status_change(lead, old_status='new', new_status='qualified', workspace=workspace)
```

### Automatic Triggers
Signals automatically handle:
- Lead creation (except demo_booking source)
- Lead status changes
- Lead assignments

## Template Management UI

Access at: `/settings/email-templates`

Features:
- Create/Edit templates with rich text editor
- Select trigger type to auto-populate default content
- Preview emails before sending
- Send test emails
- Manage active/inactive state per template

## Email Service

The email service handles:
- Variable replacement in subject and body
- HTML and plain text versions
- Resend API integration
- Error handling and logging

```python
from apps.emails.services.template_service import EmailTemplateService

# Send template email
EmailTemplateService.send_template_email(
    template=template,
    to_email='recipient@example.com',
    context={'event_name': 'Annual Conference', ...}
)
```

## Logging

All email activities are logged:
```
[INFO] Lead created via manual: john@example.com, triggering emails...
[OK] Email sent to john@example.com. Resend response: {'id': 'xxx'}
[ERROR] Failed to send email to john@example.com: Invalid API key
```

## Troubleshooting

### Emails not sending?

1. **Check Resend API Key**: Ensure `RESEND_API_KEY` is set correctly
2. **Verify From Email**: Use a verified domain in `RESEND_FROM_EMAIL`
3. **Check Template Active**: Template must have `is_active=true`
4. **Check Trigger Enabled**: Trigger must have `is_enabled=true`
5. **Check Logs**: Look for error messages in console output

### Test with sample data:
```bash
# Send test email with sample variables
POST /api/v1/{workspace_id}/email-templates/{template_id}/test/
{
  "to_email": "your-email@example.com"
}
```

## Development

### Adding New Triggers

1. Add trigger type to `EmailTrigger.TRIGGER_TYPE_CHOICES`
2. Add to `TRIGGER_CATEGORY_MAP`
3. Add default content to `get_default_content()`
4. Create trigger function in `trigger_service.py`
5. Hook into appropriate signal or view

### Custom Variables

Add new variables in `EmailTemplate.get_variables_for_category()` and update context builders in `trigger_service.py`.
