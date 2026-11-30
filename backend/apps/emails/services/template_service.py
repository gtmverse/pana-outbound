"""
Service for rendering email templates with variable replacement.
"""
import re
from typing import Dict, Any, Optional
from django.conf import settings
import resend

from apps.emails.models import EmailTemplate
from apps.leads.services.badge_qr import (
    BADGE_QR_CONTENT_ID,
    embed_badge_qr_in_html,
    inline_badge_qr_attachment,
)


class EmailTemplateService:
    """Service for rendering and sending email templates."""
    
    @staticmethod
    def render_template(template: EmailTemplate, context: Dict[str, Any]) -> Dict[str, str]:
        """
        Render an email template with the given context.
        
        Args:
            template: The EmailTemplate instance to render
            context: Dictionary of variable values to substitute
            
        Returns:
            Dictionary with 'subject', 'body_html', and 'body_text' keys
        """
        def replace_variables(text: str, ctx: Dict[str, Any]) -> str:
            """Replace {variable} placeholders with context values."""
            if not text:
                return text
            
            def replacer(match):
                var_name = match.group(1)
                value = ctx.get(var_name, match.group(0))  # Keep original if not found
                return str(value) if value is not None else ''
            
            return re.sub(r'\{(\w+)\}', replacer, text)
        
        return {
            'subject': replace_variables(template.subject, context),
            'body_html': embed_badge_qr_in_html(
                replace_variables(template.body_html, context),
                context,
            ),
            'body_text': replace_variables(template.body_text, context) if template.body_text else '',
        }
    
    @staticmethod
    def send_email(
        to_email: str,
        subject: str,
        body_html: str,
        body_text: str = '',
        from_email: Optional[str] = None,
        reply_to: Optional[str] = None,
        attachments: Optional[list] = None,
    ) -> Dict[str, Any]:
        """
        Send an email using Resend.
        
        Args:
            to_email: Recipient email address
            subject: Email subject
            body_html: HTML content
            body_text: Plain text content (optional)
            from_email: Sender email (uses default if not provided)
            
        Returns:
            Resend API response
        """
        if not settings.RESEND_API_KEY:
            print("[WARNING] RESEND_API_KEY not configured. Email not sent.")
            return {"id": None, "error": "Email service not configured"}
        
        resend.api_key = settings.RESEND_API_KEY
        from_address = from_email or settings.RESEND_FROM_EMAIL
        
        try:
            params = {
                "from": from_address,
                "to": [to_email],
                "subject": subject,
                "html": body_html,
            }
            
            if body_text:
                params["text"] = body_text
            if reply_to:
                params["reply_to"] = reply_to
            if attachments:
                params["attachments"] = attachments

            response = resend.Emails.send(params)
            print(f"[OK] Email sent to {to_email}. Resend response: {response}")
            return response
            
        except Exception as e:
            print(f"[ERROR] Failed to send email to {to_email}: {str(e)}")
            return {"id": None, "error": str(e)}
    
    @classmethod
    def send_template_email(
        cls,
        template: EmailTemplate,
        to_email: str,
        context: Dict[str, Any],
        from_email: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Render and send an email template.
        
        Args:
            template: The EmailTemplate instance to send
            to_email: Recipient email address
            context: Dictionary of variable values
            from_email: Sender email (optional)
            
        Returns:
            Resend API response
        """
        if not template.is_active:
            print(f"[WARNING] Template '{template.name}' is inactive. Email not sent.")
            return {"id": None, "error": "Template is inactive"}
        
        rendered = cls.render_template(template, context)

        body_text = rendered["body_text"]
        badge_url = (context.get("badge_url") or "").strip()
        html = rendered["body_html"] or ""
        if badge_url and (
            "View your check-in pass" in html
            or badge_url in html
            or BADGE_QR_CONTENT_ID in html
        ):
            pass_line = f"\n\nYour check-in pass: {badge_url}"
            body_text = f"{body_text}{pass_line}" if body_text else pass_line.strip()

        attachments = None
        if badge_url and BADGE_QR_CONTENT_ID in rendered["body_html"]:
            qr_value = (context.get("badge_code") or "").strip() or badge_url
            attachments = [inline_badge_qr_attachment(qr_value)]

        return cls.send_email(
            to_email=to_email,
            subject=rendered['subject'],
            body_html=rendered['body_html'],
            body_text=body_text,
            from_email=from_email,
            attachments=attachments,
        )
