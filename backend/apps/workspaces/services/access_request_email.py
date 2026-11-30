"""Emails for domain-based workspace access requests."""

from common.platform_email import send_platform_email


def send_domain_access_request_email(
    *,
    admin_emails: list[str],
    workspace_name: str,
    requester_name: str,
    requester_email: str,
    approve_url: str,
    decline_url: str,
) -> dict:
    recipients = [e.strip() for e in (admin_emails or []) if e and str(e).strip()]
    if not recipients:
        return {'id': None, 'error': 'No admin recipients'}

    return send_platform_email(
        'domain_access_request',
        recipients,
        {
            'workspace_name': workspace_name,
            'requester_name': requester_name or requester_email.split('@')[0],
            'requester_email': requester_email,
            'approve_link': approve_url,
            'decline_link': decline_url,
        },
    )


def send_domain_access_declined_email(*, to_email: str, workspace_name: str) -> dict:
    return send_platform_email(
        'domain_access_declined',
        to_email,
        {'workspace_name': workspace_name},
    )
