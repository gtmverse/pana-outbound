"""
Service for handling email triggers based on system events.
"""
from typing import Dict, Any, Iterable, List, Optional

from django.conf import settings
from django.contrib.auth import get_user_model

from apps.emails.models import EmailTrigger
from apps.emails.services.platform_template_email import send_workspace_template_email
from apps.emails.services.customer_delivery import send_customer_template_email
from apps.email_campaigns.models import SendLogSource


def _user_display_name(user) -> str:
    """Best-effort human name for a user (falls back to email)."""
    if not user:
        return ''
    return (
        getattr(user, 'name', None)
        or getattr(user, 'full_name', None)
        or getattr(user, 'first_name', None)
        or getattr(user, 'email', None)
        or ''
    )


def _frontend_base_url() -> str:
    """App URL (for building links inside emails). Falls back to APP_DOMAIN env."""
    return (
        getattr(settings, 'FRONTEND_URL', '')
        or getattr(settings, 'APP_DOMAIN', '')
        or ''
    ).rstrip('/')


def resolve_lead_workspace(lead):
    """
    Resolve the workspace that owns this lead for email delivery.

    Order matters: the lead's own workspace is authoritative (mailbox + templates
    live there). Capturer membership is a fallback only — a user may belong to
    multiple workspaces and ``.first()`` would otherwise pick an arbitrary one.
    """
    if getattr(lead, 'workspace_id', None):
        from apps.workspaces.models import Workspace

        workspace = Workspace.objects.filter(pk=lead.workspace_id).first()
        if workspace:
            return workspace

    captured_by = getattr(lead, 'captured_by', None)
    if captured_by:
        from apps.workspaces.models import WorkspaceMembership

        membership = WorkspaceMembership.objects.filter(
            user=captured_by,
            is_active=True,
        ).first()
        if membership:
            return membership.workspace

    return None


def _outbound_opener(lead) -> str:
    """AI-written opening line stored on the lead by the autopilot pipeline."""
    payload = getattr(lead, 'raw_payload', None) or {}
    if not isinstance(payload, dict):
        return ''
    outbound = payload.get('outbound') or {}
    if not isinstance(outbound, dict):
        return ''
    return str(outbound.get('opener', '') or '')


def _account_name(lead) -> str:
    """Company name from the linked Account, else the lead's free-text company."""
    if getattr(lead, 'account_id', None):
        account = getattr(lead, 'account', None)
        if account is not None and getattr(account, 'name', ''):
            return account.name
    return getattr(lead, 'company', '') or ''


class EmailTriggerService:
    """Service for triggering emails based on system events."""
    
    @staticmethod
    def get_context_for_lead(lead, workspace=None) -> Dict[str, Any]:
        """
        Build context dictionary for lead-related emails.
        
        Args:
            lead: Lead model instance
            workspace: Optional workspace instance
            
        Returns:
            Dictionary with lead context variables
        """
        fn = (getattr(lead, 'first_name', '') or '').strip()
        ln = (getattr(lead, 'last_name', '') or '').strip()
        display = getattr(lead, 'display_name', None) or ''
        if not display.strip():
            display = f"{fn} {ln}".strip() or str(getattr(lead, 'email', '') or '')
        # Leads captured with only a full name (e.g. from a badge) have no split
        # name fields, so derive them from the display name.
        if not fn and not ln and '@' not in display:
            parts = display.split()
            if parts:
                fn, ln = parts[0], ' '.join(parts[1:])

        assigned_to = getattr(lead, 'assigned_to', None)
        captured_by = getattr(lead, 'captured_by', None)

        context = {
            'lead_name': display,
            'lead_first_name': fn,
            'lead_last_name': ln,
            'lead_email': lead.email if hasattr(lead, 'email') else '',
            'lead_phone': getattr(lead, 'phone', '') or '',
            'lead_company': lead.company if hasattr(lead, 'company') else '',
            'lead_source': lead.get_source_display() if hasattr(lead, 'get_source_display') else str(getattr(lead, 'source', '') or ''),
            'lead_status': lead.get_status_display() if hasattr(lead, 'get_status_display') else str(getattr(lead, 'status', '') or ''),
            'sender_name': _user_display_name(captured_by) or _user_display_name(assigned_to),
            'sender_email': (
                (getattr(captured_by, 'email', None) or '').strip()
                or (getattr(assigned_to, 'email', None) or '').strip()
            ),
            # Customer-facing "assigned rep" (kept for backward compatibility with existing templates)
            'assigned_to': _user_display_name(assigned_to),
            # Internal-notification helpers
            'team_member_name': _user_display_name(captured_by),
            'team_member_email': getattr(captured_by, 'email', '') or '',
            'assigned_to_name': _user_display_name(assigned_to),
            'assigned_to_email': getattr(assigned_to, 'email', '') or '',
            # Legacy free-text label on the lead; kept so older templates render.
            'event_name': getattr(lead, 'event_name', '') or '',
            # Autopilot / AI-generated sequence variables.
            'lead_title': getattr(lead, 'job_title', '') or '',
            'personalized_line': _outbound_opener(lead),
            'account_name': _account_name(lead),
        }

        # Deep link to the lead in the dashboard
        base = _frontend_base_url()
        lead_id = getattr(lead, 'id', None)
        workspace_id = (
            getattr(workspace, 'id', None) if workspace else getattr(lead, 'workspace_id', None)
        )
        if base and lead_id and workspace_id:
            context['lead_url'] = f"{base}/w/{workspace_id}/leads/{lead_id}"
        else:
            context['lead_url'] = ''

        if workspace:
            context.update({
                'workspace_name': workspace.name if hasattr(workspace, 'name') else str(workspace),
                'company_name': workspace.name if hasattr(workspace, 'name') else '',
            })

        return context
    
    @classmethod
    def trigger_lead_emails(
        cls,
        trigger_type: str,
        lead,
        workspace=None,
        to_email: Optional[str] = None,
    ) -> list:
        """
        Trigger emails for a lead-related action.
        
        All emails are sent to the lead customer's email address.
        
        Args:
            trigger_type: Type of trigger (e.g., 'lead_created')
            lead: Lead model instance
            workspace: Workspace instance
            to_email: Override recipient email (for lead contact)
            
        Returns:
            List of send results
        """
        results = []

        if not workspace:
            workspace = resolve_lead_workspace(lead)

        if not workspace:
            print(f"[WARNING] No workspace found for lead trigger '{trigger_type}'")
            return results


        # When an active nurture sequence owns this trigger for the lead,
        # skip the one-shot template email to avoid duplicate outreach.
        from apps.email_campaigns.services.enrollment import (
            NURTURE_SEQUENCE_TRIGGERS,
            lead_has_nurture_sequence,
        )

        if (
            trigger_type in NURTURE_SEQUENCE_TRIGGERS
            and lead_has_nurture_sequence(workspace.id, lead, trigger_type)
        ):
            print(
                f"[INFO] Skipping one-shot '{trigger_type}' for lead {lead.id} — "
                f"active matching sequence owns nurture"
            )
            return results

        triggers = EmailTrigger.objects.filter(
            template__workspace=workspace,
            template__is_active=True,
            trigger_type=trigger_type,
            is_enabled=True,
        ).select_related('template')

        if not triggers.exists():
            print(f"[INFO] No active triggers found for '{trigger_type}' in workspace {workspace.id}")
            return results
        
        context = cls.get_context_for_lead(lead, workspace)
        
        # Always send to the lead customer's email
        recipient = to_email or (lead.email if hasattr(lead, 'email') else None)
        
        if not recipient:
            print(f"[WARNING] No recipient email found for lead {lead.id}")
            return results
        
        for trigger in triggers:
            # TODO: If delay_minutes > 0, queue for later sending via Celery
            if trigger.delay_minutes > 0:
                print(f"[INFO] Delayed email queued: {trigger.template.name} in {trigger.delay_minutes} minutes")
            
            result = send_customer_template_email(
                workspace,
                template=trigger.template,
                to_email=recipient,
                context=context,
                trigger_type=trigger_type,
                source=SendLogSource.LEAD_TRIGGER,
                lead=lead,
            )
            results.append({
                'trigger': trigger.trigger_type,
                'template': trigger.template.name,
                'recipient': recipient,
                'result': result,
            })
        
        return results

    @staticmethod
    def _collect_internal_recipients(lead, workspace, trigger, internal_cc=None) -> List[str]:
        """
        Build a deduped list of internal recipient emails for team notifications.

        Sources:
          - All active workspace admins
          - The team member who captured the lead (captured_by)
          - The team member the lead is assigned to (assigned_to)
          - Extra emails from trigger.conditions['internal_cc'] (list of strings)

        The lead's own email is excluded so they never see themselves on the thread.
        """
        from apps.workspaces.models import WorkspaceMembership

        emails: List[str] = []
        seen_lower = set()

        def _add(email: Optional[str]):
            if not email:
                return
            email = email.strip()
            if not email or '@' not in email:
                return
            key = email.lower()
            if key in seen_lower:
                return
            seen_lower.add(key)
            emails.append(email)

        # # 1) Workspace admins
        # admin_emails = (
        #     WorkspaceMembership.objects.filter(
        #         workspace=workspace, is_active=True, role='admin', user__isnull=False,
        #     )
        #     .select_related('user')
        #     .values_list('user__email', flat=True)
        # )
        # for e in admin_emails:
        #     _add(e)

        # # 3) Capturer (who created the lead)
        # captured_by = getattr(lead, 'captured_by', None)
        # if captured_by:
        #     _add(getattr(captured_by, 'email', None))

        # # 4) Assignee
        # assigned_to = getattr(lead, 'assigned_to', None)
        # if assigned_to:
        #     _add(getattr(assigned_to, 'email', None))

        # 5) Admin-configured CC list (conditions.internal_cc: string[] | "a,b,c")
        conditions = getattr(trigger, 'conditions', {}) or {}
        selected_members = conditions.get("selected_members", [])
        print("#########################################:", selected_members)
        User = get_user_model()

        if selected_members:
            users = User.objects.filter(
                id__in=selected_members
            ).only("email")

            for user in users:
                _add(user.email)
        extra = conditions.get('internal_cc') or []
        if isinstance(extra, str):
            extra = [p.strip() for p in extra.split(',')]
        if isinstance(extra, Iterable):
            for e in extra:
                _add(e if isinstance(e, str) else None)

        # Exclude the lead's own email
        lead_email = (getattr(lead, 'email', '') or '').strip().lower()
        if lead_email:
            emails = [e for e in emails if e.lower() != lead_email]

        return emails

    @classmethod
    def trigger_internal_lead_emails(
        cls,
        trigger_type: str,
        lead,
        workspace=None,
    ) -> list:
        """
        Trigger internal team notification emails for a lead action.

        Unlike ``trigger_lead_emails`` (which sends to the lead), this resolves
        recipients from the workspace team: admins, capturer,
        assignee, plus any admin-configured CC addresses on the trigger.
        Each recipient is sent a separate email (not one mass send).
        """
        results: list = []

        if not workspace:
            workspace = resolve_lead_workspace(lead)

        if not workspace:
            print(f"[WARNING] No workspace for internal lead trigger '{trigger_type}'")
            return results

        triggers = EmailTrigger.objects.filter(
            template__workspace=workspace,
            template__is_active=True,
            trigger_type=trigger_type,
            is_enabled=True,
        ).select_related('template')

        if not triggers.exists():
            print(f"[INFO] No active internal triggers for '{trigger_type}' in workspace {workspace.id}")
            return results

        context = cls.get_context_for_lead(lead, workspace)

        for trigger in triggers:
            conditions = trigger.conditions or {}
            internal_cc = conditions.get("internal_cc", []) 
            recipients = cls._collect_internal_recipients(lead, workspace, trigger, internal_cc)
            print("##########################################:", recipients)
            if not recipients:
                print(f"[INFO] No internal recipients resolved for '{trigger_type}' (workspace {workspace.id})")
                continue

            # Delay not honored yet (same as other triggers); log for visibility.
            if trigger.delay_minutes > 0:
                print(
                    f"[INFO] Internal email delay requested but not implemented: "
                    f"{trigger.template.name} in {trigger.delay_minutes} minutes"
                )

            for recipient in recipients:
                result = send_workspace_template_email(
                    template=trigger.template,
                    to_email=recipient,
                    context=context,
                    trigger_type=trigger_type,
                )
                results.append({
                    'trigger': trigger.trigger_type,
                    'template': trigger.template.name,
                    'recipient': recipient,
                    'result': result,
                })

        return results


# Convenience functions for use in signals/views
def on_lead_created(lead, workspace=None):
    """Call when a new lead is created."""
    return EmailTriggerService.trigger_lead_emails(
        trigger_type='lead_created',
        lead=lead,
        workspace=workspace,
    )

def on_lead_created_internal(lead, workspace=None):
    """
    Notify the internal team when a new lead is captured.

    Sends a templated email to workspace admins, capturer,
    assignee, and any admin-configured CC addresses. Independent of the
    customer-facing ``lead_created`` trigger — both can fire for the same lead.
    """
    return EmailTriggerService.trigger_internal_lead_emails(
        trigger_type='lead_created_internal',
        lead=lead,
        workspace=workspace,
    )


def on_lead_assigned(lead, workspace=None):
    """
    Call when a lead is assigned to a user.
    Email will be sent to the lead customer, not the assignee.
    """
    return EmailTriggerService.trigger_lead_emails(
        trigger_type='lead_assigned',
        lead=lead,
        workspace=workspace,
    )


def on_lead_status_change(lead, old_status, new_status, workspace=None):
    """Call when a lead's status changes."""
    return EmailTriggerService.trigger_lead_emails(
        trigger_type='lead_status_change',
        lead=lead,
        workspace=workspace,
    )
