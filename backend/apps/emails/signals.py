"""
Signal handlers for triggering automated emails.
"""
from django.db.models.signals import post_save, pre_save
from django.dispatch import receiver
from apps.leads.models import Lead
from apps.emails.services.trigger_service import (
    on_lead_created,
    on_lead_created_internal,
    on_lead_assigned,
    on_lead_status_change,
    resolve_lead_workspace,
)


#: Lead sources that are cold prospects, not inbound contacts.
OUTBOUND_SOURCED = ('apollo', 'autopilot')


@receiver(post_save, sender=Lead)
def handle_lead_save(sender, instance, created, **kwargs):
    """
    Handle Lead creation and updates to trigger appropriate emails.
    """
    # Skip if this is triggered during demo booking conversion (handled separately)
    if hasattr(instance, '_skip_email_trigger'):
        return

    workspace = resolve_lead_workspace(instance)
    if not workspace:
        return
    
    # Handle new lead creation (only if NOT from demo_booking source)
    if created and instance.source != 'demo_booking':
        # Prospects sourced for outbound (Apollo / autopilot) never asked to hear
        # from us; their first touch is the campaign sequence, not a welcome email.
        if instance.source not in OUTBOUND_SOURCED:
            print(f"[INFO] Lead created via {instance.source}: {instance.email}, triggering emails...")
            on_lead_created(instance, workspace)
        # Also notify the internal team (admins + owner + capturer + assignee + CC list).
        # Isolated so a failure here doesn't block the customer-facing email above.
        try:
            on_lead_created_internal(instance, workspace)
        except Exception as e:
            print(f"[ERROR] Internal lead notification failed: {e}")
    elif not created:
        # Check if status changed
        if hasattr(instance, '_old_status') and instance._old_status != instance.status:
            print(f"[INFO] Lead status changed: {instance._old_status} -> {instance.status}")
            try:
                on_lead_status_change(instance, instance._old_status, instance.status, workspace)
            except Exception as e:
                print(f"[ERROR] lead_status_change failed: {e}")
        
        # Check if assigned user changed
        if hasattr(instance, '_old_assigned_to') and instance._old_assigned_to != instance.assigned_to:
            print(f"[INFO] Lead assigned to: {instance.assigned_to}")
            try:
                on_lead_assigned(instance, workspace)
            except Exception as e:
                print(f"[ERROR] lead_assigned failed: {e}")


@receiver(pre_save, sender=Lead)
def track_lead_changes(sender, instance, **kwargs):
    """
    Track changes to Lead fields before saving.
    """
    if instance.pk:
        try:
            old_instance = Lead.objects.get(pk=instance.pk)
            instance._old_status = old_instance.status
            instance._old_assigned_to = getattr(old_instance, 'assigned_to', None)
        except Lead.DoesNotExist:
            pass
