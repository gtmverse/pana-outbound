"""Signal handlers for automatic sequence enrollment."""

from django.db.models.signals import post_save, pre_save
from django.dispatch import receiver

from apps.email_campaigns.models import SequenceTriggerType
from apps.email_campaigns.services.enrollment import (
    enroll_leads_for_trigger,
    maybe_enroll_lead_in_synced_audiences,
)
from apps.leads.models.lead import Lead


def _assigned_to_changed(instance) -> bool:
    if not getattr(instance, 'assigned_to_id', None):
        return False
    if not hasattr(instance, '_old_assigned_to'):
        return False
    old = instance._old_assigned_to
    old_id = getattr(old, 'pk', old) if old is not None else None
    return old_id != instance.assigned_to_id


def _is_event_registrant(lead) -> bool:
    try:
        from apps.leads.services.attendee_pass import lead_is_event_registrant

        return lead_is_event_registrant(lead)
    except Exception:
        return False


@receiver(pre_save, sender=Lead)
def stash_previous_lead_email(sender, instance, **kwargs):
    if not instance.pk:
        instance._old_email = None
        return
    previous = (
        Lead.objects.filter(pk=instance.pk).values_list('email', flat=True).first()
    )
    instance._old_email = previous


def _carry_unsubscribe_on_email_change(lead: Lead) -> None:
    old_email = getattr(lead, '_old_email', None)
    new_email = lead.email
    if not lead.workspace_id or not old_email or not new_email:
        return
    from apps.email_campaigns.models import EmailUnsubscribe, UnsubscribeSource
    from apps.email_campaigns.services.unsubscribe import (
        is_unsubscribed,
        record_unsubscribe,
    )

    old_norm = EmailUnsubscribe.normalize_email(old_email)
    new_norm = EmailUnsubscribe.normalize_email(new_email)
    if not old_norm or old_norm == new_norm:
        return
    if is_unsubscribed(lead.workspace_id, old_norm):
        record_unsubscribe(
            lead.workspace_id,
            new_norm,
            source=UnsubscribeSource.MANUAL,
        )


@receiver(post_save, sender=Lead)
def enroll_lead_in_sequences(sender, instance, created, **kwargs):
    if not instance.workspace_id:
        return

    if not created:
        _carry_unsubscribe_on_email_change(instance)

    if created:
        # Form/event registrants join the registration journey, not generic
        # lead_created / event_followup invite drips.
        if instance.event_id and _is_event_registrant(instance):
            enroll_leads_for_trigger(
                instance.workspace_id,
                instance,
                SequenceTriggerType.EVENT_REGISTRATION,
            )
            maybe_enroll_lead_in_synced_audiences(instance)
            return

        enroll_leads_for_trigger(
            instance.workspace_id,
            instance,
            SequenceTriggerType.LEAD_CREATED,
        )
        if instance.event_id:
            enroll_leads_for_trigger(
                instance.workspace_id,
                instance,
                SequenceTriggerType.EVENT_FOLLOWUP,
            )
        maybe_enroll_lead_in_synced_audiences(instance)
        return

    update_fields = kwargs.get('update_fields')
    if update_fields is None or 'status' in update_fields:
        enroll_leads_for_trigger(
            instance.workspace_id,
            instance,
            SequenceTriggerType.LEAD_STATUS_CHANGE,
        )
    if update_fields is None or 'assigned_to' in update_fields:
        if _assigned_to_changed(instance):
            enroll_leads_for_trigger(
                instance.workspace_id,
                instance,
                SequenceTriggerType.LEAD_ASSIGNED,
            )
    # Lead fields that can change audience membership (status, event, consent, …).
    maybe_enroll_lead_in_synced_audiences(instance)
