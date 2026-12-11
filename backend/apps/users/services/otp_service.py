import resend
from django.conf import settings

from apps.users.models import OTP
from common.platform_email import send_platform_email


def generate_otp_code():
    import secrets
    import string
    return ''.join(secrets.choice(string.digits) for i in range(6))


def send_otp_email(email, code):
    """Send login OTP (legacy inline HTML — not in React Email product UI)."""
    if not settings.RESEND_API_KEY:
        import logging
        logging.getLogger(__name__).warning(
            "RESEND_API_KEY not configured; OTP email to %s not sent",
            email,
        )
        return

    resend.api_key = settings.RESEND_API_KEY
    from_email = settings.RESEND_FROM_EMAIL

    html_content = f"""
<!DOCTYPE html>
<html>
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body style="font-family: -apple-system, sans-serif; margin: 0; padding: 40px 20px; background-color: #f4f4f5;">
    <p style="text-align: center; font-size: 16px; color: #64748b;">Your verification code:</p>
    <p style="text-align: center; font-size: 40px; font-weight: 800; letter-spacing: 0.2em; color: #f97316;">{code}</p>
    <p style="text-align: center; font-size: 14px; color: #94a3b8;">Expires in 10 minutes.</p>
</body>
</html>
    """

    try:
        resend.Emails.send({
            "from": from_email,
            "to": [email],
            "subject": f"Your Verification Code: {code}",
            "html": html_content,
        })
    except Exception as e:
        print(f"[ERROR] Failed to send OTP email to {email}: {str(e)}")


def _app_url() -> str:
    return (getattr(settings, 'APP_DOMAIN', None) or 'http://localhost:3000').rstrip('/')


def send_welcome_email(email, name):
    """Send welcome email to new users."""
    send_platform_email(
        'welcome',
        email,
        {
            'name': name or 'there',
            'app_url': _app_url(),
        },
    )


def send_password_reset_email(email, token):
    """Send password reset instructions."""
    reset_url = f"{_app_url()}/reset-password?token={token}"
    send_platform_email(
        'password_reset',
        email,
        {'reset_link': reset_url},
    )


def send_deletion_verification_otp_email(email: str, code: str) -> None:
    """Send OTP for account deletion confirmation."""
    formatted = f"{code[:3]} {code[3:]}" if len(code) == 6 else code
    send_platform_email(
        'account_deletion_otp',
        email,
        {'code': formatted},
    )


def send_account_deletion_scheduled_email(
    email: str,
    *,
    scheduled_at,
    cancel_token: str,
) -> None:
    cancel_url = f"{_app_url()}/account-deletion/cancel?token={cancel_token}"
    send_platform_email(
        'account_deletion_scheduled',
        email,
        {
            'scheduled_at': scheduled_at.strftime('%B %d, %Y at %H:%M UTC'),
            'cancel_link': cancel_url,
        },
    )


def send_account_deletion_cancelled_email(email: str) -> None:
    send_platform_email(
        'account_deletion_cancelled',
        email,
        {'app_url': _app_url()},
    )


def send_account_deletion_executed_email(email: str) -> None:
    send_platform_email('account_deletion_executed', email, {})
