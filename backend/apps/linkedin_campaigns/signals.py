
import logging

from django.db import transaction
from django.db.models.signals import post_save
from django.dispatch import receiver

from apps.leads.models.lead import Lead
from apps.linkedin_campaigns.models import LinkedInSequenceTriggerType
from apps.linkedin_campaigns.services.enrollment import (
    enroll_leads_for_trigger,
    maybe_enroll_lead_in_synced_audiences,
)

logger = logging.getLogger(__name__)


@receiver(post_save, sender=Lead)
def enroll_lead_in_linkedin_sequences(sender, instance, created, **kwargs):
    if not instance.workspace_id:
        return
    try:
        with transaction.atomic():
            if created:
                enroll_leads_for_trigger(
                    instance.workspace_id,
                    instance,
                    LinkedInSequenceTriggerType.LEAD_CREATED,
                )
            else:
                update_fields = kwargs.get('update_fields')
                if update_fields is None or 'status' in update_fields:
                    enroll_leads_for_trigger(
                        instance.workspace_id,
                        instance,
                        LinkedInSequenceTriggerType.LEAD_STATUS_CHANGE,
                    )

            maybe_enroll_lead_in_synced_audiences(instance)
    except Exception:
        logger.exception(
            'LinkedIn sequence enrollment failed for lead %s',
            instance.pk,
        )
