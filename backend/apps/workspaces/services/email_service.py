# event-management/backend/apps/workspaces/services/email_service.py
"""
Email service for workspace invitations using React Email + Resend.
"""
from django.conf import settings

from common.platform_email import send_platform_email


class InvitationEmailService:
    """Service for sending workspace invitation emails."""

    DEFAULT_ACCENT = "#2563eb"

    @staticmethod
    def send_invitation(
        to_email: str,
        workspace_name: str,
        invite_token: str,
        invited_by_name: str = None,
        role: str = None,
        logo_url: str = None,
        accent_color: str = None,
        app_origin: str = None,
    ) -> dict:
        del logo_url, accent_color  # v1: fixed Pana Space invite design

        # Olai workspaces link to the Olai app; others to Pana Outbound (APP_DOMAIN).
        app_domain = (
            app_origin or getattr(settings, 'APP_DOMAIN', 'http://localhost:3000')
        ).rstrip('/')
        invite_url = f"{app_domain}/invite/accept?token={invite_token}"
        role_label = role.replace('_', ' ').title() if role else 'Member'

        return send_platform_email(
            'workspace_invite',
            to_email,
            {
                'workspace_name': workspace_name,
                'invited_by_name': invited_by_name or 'A teammate',
                'role': role_label,
                'invite_link': invite_url,
                'invitee_email': to_email,
            },
        )

    @staticmethod
    def resend_invitation(
        to_email: str,
        workspace_name: str,
        invite_token: str,
        invited_by_name: str = None,
        role: str = None,
        logo_url: str = None,
        accent_color: str = None,
        app_origin: str = None,
    ) -> dict:
        return InvitationEmailService.send_invitation(
            to_email=to_email,
            workspace_name=workspace_name,
            invite_token=invite_token,
            invited_by_name=invited_by_name,
            role=role,
            logo_url=logo_url,
            accent_color=accent_color,
            app_origin=app_origin,
        )
