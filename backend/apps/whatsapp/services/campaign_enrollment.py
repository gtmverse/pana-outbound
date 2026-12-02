import re
from django.utils import timezone
from django.db import transaction, IntegrityError
from django.db.models import Q
import logging
import uuid

from apps.whatsapp.models.campaign import WhatsAppCampaign, WhatsAppCampaignEnrollment
from apps.leads.models import Lead
from apps.email_campaigns.services.audience import build_audience_queryset

logger = logging.getLogger(__name__)

#: Rows per INSERT when enrolling an audience. A large add is thousands of
#: rows, and Django sends bulk_create as one statement unless told otherwise.
BULK_BATCH_SIZE = 500


def _enrollment_for_failed_log(log_entry):
    """The enrollment a failed send belongs to, matched on the handset."""
    from apps.whatsapp.utils import phone_match_variants

    if not log_entry.campaign_id:
        return None
    variants = phone_match_variants(log_entry.recipient_phone)
    if not variants:
        return None
    return WhatsAppCampaignEnrollment.objects.filter(
        Q(lead__phone__in=variants) | Q(lead__whatsapp_phone__in=variants),
        campaign_id=log_entry.campaign_id,
    ).first()


def record_failed_send_on_enrollment(log_entry) -> bool:
    """Count a send that never arrived against the person it was meant for.

    Steps are dispatched with .delay() and the enrolment advances immediately,
    so nothing downstream knew a send had failed. The sequence walked to the end
    and reported 'completed' — for somebody who received nothing at all.

    Counting rather than halting: one failed step should not cancel later
    steps that would still reach them. The count is what lets 'completed'
    be qualified honestly instead of claiming a success it does not have.

    Returns True when a count was recorded.
    """
    from django.db.models import F

    enrollment = _enrollment_for_failed_log(log_entry)
    if enrollment is None:
        return False

    WhatsAppCampaignEnrollment.objects.filter(pk=enrollment.pk).update(
        failed_send_count=F('failed_send_count') + 1,
    )
    logger.info(
        f"Recorded a failed send on enrollment {enrollment.id} "
        f"(template={log_entry.template_name})"
    )
    return True


def enroll_lead_in_campaigns(lead, workspace, trigger_type):
    """
    Enrolls a lead into all active WhatsApp campaigns of this workspace matching trigger_type.
    """
    if not workspace.is_whatsapp_enabled:
        logger.info(f"Skipping WhatsApp enrollment for lead {lead.id}: Workspace {workspace.id} WhatsApp toggle is OFF.")
        return 0

    # CRITICAL: WhatsApp campaigns require a phone number
    if not lead.whatsapp_number:
        logger.info(f"Skipping WhatsApp trigger '{trigger_type}' for lead {lead.id}: No phone number.")
        return 0

    if lead.whatsapp_opt_out:
        logger.info(f"Skipping WhatsApp trigger '{trigger_type}' for lead {lead.id}: Opted out.")
        return 0

    # The flag above is per lead row; this is per handset. A lead created after
    # somebody replied STOP — a later import, a form filled in a second
    # workspace — starts with the flag clear, and enrolling them would park a
    # person who has opted out in a campaign whose every send then fails,
    # reading in the analytics as a delivery problem rather than a refusal.
    from apps.whatsapp.services.opt_out import is_suppressed

    if is_suppressed(lead.whatsapp_number):
        logger.info(
            f"Skipping WhatsApp trigger '{trigger_type}' for lead {lead.id}: "
            f"number is suppressed."
        )
        return 0

    campaigns = WhatsAppCampaign.objects.filter(
        workspace=workspace,
        status='active',
        trigger_type=trigger_type
    )

    enrolled_count = 0
    for campaign in campaigns:
        try:
            # We use transaction.atomic to catch IntegrityError from the unique constraint
            # if the lead is already enrolled.
            with transaction.atomic():
                # Shared with the bulk paths so the first step's full delay is honoured.
                step_order, next_send_at = _get_next_send_at(campaign)
                if step_order is None:
                    logger.warning(f"Campaign {campaign.id} has no steps. Skipping enrollment.")
                    continue

                # Create the enrollment
                WhatsAppCampaignEnrollment.objects.create(
                    campaign=campaign,
                    lead=lead,
                    current_step_order=step_order,
                    next_send_at=next_send_at,
                    status='active'
                )
                enrolled_count += 1
                logger.info(f"Enrolled lead {lead.id} in campaign {campaign.id} ({trigger_type})")
        except IntegrityError:
            # Already enrolled
            logger.info(f"Lead {lead.id} already enrolled in campaign {campaign.id}")
            pass

    return enrolled_count




def _get_next_send_at(campaign: WhatsAppCampaign):
    from apps.whatsapp.utils import compute_step_send_time

    first_step = campaign.steps.order_by('step_order').first()
    if not first_step:
        return None, None
    return first_step.step_order, compute_step_send_time(first_step, timezone.now())


def enroll_audience_for_campaign(campaign: WhatsAppCampaign, audience_filter: dict, limit: int = None, user=None) -> dict:
    """Bulk enroll leads matching an audience filter, excluding those already enrolled or missing a phone."""
    qs = build_audience_queryset(
        campaign.workspace_id,
        audience_filter,
        require_consent=False, # WhatsApp uses opt_out
        channel='whatsapp',
        user=user,
    ).order_by('created_at')

    # Enforce WhatsApp specific conditions
    # Either number is enough — someone who gave only a WhatsApp number has an
    # empty `phone`, and the old filter dropped them entirely.
    qs = qs.filter(Q(phone__gt='') | Q(whatsapp_phone__gt='')).exclude(whatsapp_opt_out=True)

    total_matching = qs.count()
    if limit is not None:
        qs = qs[:limit]

    # Only live members are skipped. Someone removed is not in the campaign any
    # more and the preview offers them back as a candidate, so counting them as
    # 'already' made "Add all" report a number it then quietly refused to add.
    # The (campaign, lead) unique constraint means their row is revived, not
    # re-created — the same rule manual_enroll_leads follows.
    already = set(
        WhatsAppCampaignEnrollment.objects.filter(campaign=campaign)
        .exclude(status='removed')
        .values_list('lead_id', flat=True)
    )
    revivable = set(
        WhatsAppCampaignEnrollment.objects.filter(
            campaign=campaign, status='removed',
        ).values_list('lead_id', flat=True)
    )
    revived = []

    enrolled_ids = []
    skipped_ids = []
    
    enrollments_to_create = []
    step_order, next_send_at = _get_next_send_at(campaign)
    
    if step_order is None:
        logger.warning(f"Campaign {campaign.id} has no steps. Skipping bulk enrollment.")
        return {'enrolled': [], 'skipped': [], 'matched': total_matching, 'enrolled_count': 0, 'skipped_count': 0, 'truncated': False}
    
    # Suppression is by handset, so it cannot be expressed as a filter on the
    # lead queryset the way whatsapp_opt_out can. One query for the whole
    # audience rather than a lookup per person — mirroring whatsapp_number by
    # preferring the number they gave as their WhatsApp one.
    from apps.whatsapp.services.opt_out import suppressed_numbers
    from apps.whatsapp.utils import format_phone_for_whatsapp

    blocked_numbers = suppressed_numbers([
        (whatsapp_phone or phone)
        for phone, whatsapp_phone in qs.values_list('phone', 'whatsapp_phone')
    ])

    for lead in qs.iterator(chunk_size=200):
        if lead.id in already:
            skipped_ids.append(str(lead.id))
            continue

        if (
            blocked_numbers
            and format_phone_for_whatsapp(lead.whatsapp_number or '') in blocked_numbers
        ):
            skipped_ids.append(str(lead.id))
            continue

        already.add(lead.id)

        if lead.id in revivable:
            revived.append(lead.id)
            enrolled_ids.append(str(lead.id))
            continue

        enrollments_to_create.append(WhatsAppCampaignEnrollment(
            campaign=campaign,
            lead=lead,
            current_step_order=step_order,
            next_send_at=next_send_at,
            status='active'
        ))
        enrolled_ids.append(str(lead.id))

    if revived:
        WhatsAppCampaignEnrollment.objects.filter(
            campaign=campaign, lead_id__in=revived, status='removed',
        ).update(
            status='active',
            current_step_order=step_order,
            next_send_at=next_send_at,
        )

    if enrollments_to_create:
        WhatsAppCampaignEnrollment.objects.bulk_create(
            enrollments_to_create, ignore_conflicts=True,
            batch_size=BULK_BATCH_SIZE,
        )

    return {
        'enrolled': enrolled_ids,
        'skipped': skipped_ids,
        'matched': total_matching,
        'enrolled_count': len(enrolled_ids),
        'skipped_count': len(skipped_ids),
        'truncated': limit is not None and total_matching > limit,
    }


def manual_enroll_leads(workspace_id: str, campaign: WhatsAppCampaign, lead_ids: list[str], user=None) -> dict:
    """Manually enroll specific leads into a WhatsApp campaign."""
    # Anything that is not a UUID can never match a lead, so it is skipped here
    # rather than reaching the query: `id__in=` raises ValidationError on a
    # malformed id and uuid.UUID() raises ValueError on None, and both surfaced
    # as a 500 on manual-enroll instead of a skipped row.
    requested_ids = []
    malformed_ids = []
    for lead_id in lead_ids or []:
        try:
            requested_ids.append(uuid.UUID(str(lead_id)))
        except (ValueError, TypeError, AttributeError):
            malformed_ids.append(str(lead_id))

    # Enforce workspace isolation, opt-in, and phone number requirement
    valid_leads = list(Lead.objects.filter(
        id__in=requested_ids,
        workspace_id=workspace_id,
        whatsapp_opt_out=False
    ).filter(Q(phone__gt='') | Q(whatsapp_phone__gt='')))

    # Two lead rows can hold the same phone — the contacts CSV importer
    # identifies people by email, so a row with a new address and a number
    # already on file makes a second lead for the same person. Enrolling both
    # sends that person the campaign twice. Identity here is the number, since
    # that is the only thing a WhatsApp message is addressed to; the
    # longest-standing row wins so history stays on the record that has it.
    from apps.whatsapp.utils import format_phone_for_whatsapp

    valid_leads.sort(key=lambda l: (l.captured_at is None, l.captured_at))

    # Numbers this campaign already reaches. Collapsing only within the batch
    # missed the ordinary case: two CSV files imported one after the other are
    # two calls, so the second file's row for the same handset arrived as a
    # lead nobody had enrolled yet and was enrolled again.
    enrolled_numbers = WhatsAppCampaignEnrollment.objects.filter(
        campaign=campaign,
    ).exclude(
        status='removed',
    ).values_list('lead__phone', 'lead__whatsapp_phone')
    seen_numbers = {
        key
        for pair in enrolled_numbers
        for key in (format_phone_for_whatsapp(p or '') for p in pair)
        if key
    }
    deduped, duplicate_ids = [], []
    for lead in valid_leads:
        key = format_phone_for_whatsapp(lead.whatsapp_number or '')
        if key and key in seen_numbers:
            duplicate_ids.append(str(lead.id))
            continue
        if key:
            seen_numbers.add(key)
        deduped.append(lead)
    valid_leads = deduped

    leads_by_id = {lead.id: lead for lead in valid_leads}
    valid_lead_ids = set(leads_by_id.keys())

    invalid_ids = set(malformed_ids) | {
        str(lead_id) for lead_id in requested_ids if lead_id not in valid_lead_ids
    }
    invalid_ids -= set(duplicate_ids)

    existing = WhatsAppCampaignEnrollment.objects.filter(
        campaign=campaign, lead_id__in=valid_lead_ids,
    )
    already_enrolled = set(
        existing.exclude(status='removed').values_list('lead_id', flat=True)
    )
    # A previously removed person can be added back. The (campaign, lead) unique
    # constraint means the old row has to be revived, not re-created.
    revived = set(
        existing.filter(status='removed').values_list('lead_id', flat=True)
    )

    enrollments_to_create = []
    enrolled_ids = []
    skipped_ids = list(invalid_ids) + duplicate_ids
    
    step_order, next_send_at = _get_next_send_at(campaign)
    
    if step_order is None:
        logger.warning(f"Campaign {campaign.id} has no steps. Skipping manual enrollment.")
        return {'enrolled': [], 'skipped': list(lead_ids), 'enrolled_count': 0, 'skipped_count': len(lead_ids)}

    for lead_id in valid_lead_ids:
        if lead_id in already_enrolled:
            skipped_ids.append(str(lead_id))
            continue

        if lead_id in revived:
            enrolled_ids.append(str(lead_id))
            continue

        enrollments_to_create.append(WhatsAppCampaignEnrollment(
            campaign=campaign,
            lead_id=lead_id,
            current_step_order=step_order,
            next_send_at=next_send_at,
            status='active'
        ))
        enrolled_ids.append(str(lead_id))

    if revived:
        existing.filter(status='removed').update(
            status='active',
            current_step_order=step_order,
            next_send_at=next_send_at,
        )

    if enrollments_to_create:
        WhatsAppCampaignEnrollment.objects.bulk_create(
            enrollments_to_create, ignore_conflicts=True,
            batch_size=BULK_BATCH_SIZE,
        )

    return {
        'enrolled': enrolled_ids,
        'skipped': skipped_ids,
        'enrolled_count': len(enrolled_ids),
        'skipped_count': len(skipped_ids)
    }

def get_campaign_preview_leads(campaign, *, scope=None):
    """
    Returns the workspace's leads as enrollment candidates, annotated with
    `is_enrolled` and `preview_status`.

    `scope` is accepted for API compatibility and ignored: the audience is
    always the workspace's contacts.
    """
    from django.db.models import Exists, OuterRef, Case, When, Value, CharField, Q

    # Someone who was removed is not in the campaign any more — they should read
    # as addable again, not sit there marked "Yes".
    enrolled = WhatsAppCampaignEnrollment.objects.filter(
        campaign=campaign, lead=OuterRef('pk')
    ).exclude(status='removed')

    qs = Lead.objects.filter(workspace_id=campaign.workspace_id)

    return qs.distinct().annotate(
        is_enrolled=Exists(enrolled),
        preview_status=Case(
            When(whatsapp_opt_out=True, then=Value('Skipped - opted out')),
            # `whatsapp_phone` alone decides this, because Lead.whatsapp_number
            # reads that column alone. They stay in the list rather than being
            # filtered out, so the missing number is visible.
            #
            # isnull is spelled out because `whatsapp_phone` may be NULL and SQL
            # `IN ('', NULL)` never matches a NULL.
            When(
                Q(whatsapp_phone__isnull=True) | Q(whatsapp_phone=''),
                then=Value('Skipped - no WhatsApp number'),
            ),
            default=Value('Ready'),
            output_field=CharField()
        )
    )



def enroll_phone_numbers(campaign: WhatsAppCampaign, raw_numbers, user=None) -> dict:
    """Add people to a campaign by phone number alone.

    The List and Manual pickers both work off Contacts, so neither could reach
    someone who is not a contact yet. This takes the numbers as typed, reuses whoever is already on file, and creates a
    lead for the rest so the campaign has something to enrol.

    Returns per-number outcomes rather than one count: 'this number was already
    in the campaign' and 'this number is not a phone number' need different
    fixes from whoever pasted the list.
    """
    from apps.leads.models.person import Person
    from apps.whatsapp.utils import format_phone_for_whatsapp, phone_match_variants

    # A string here used to be iterated character by character, so one pasted
    # number came back as twelve invalid ones. The splitting lived in the view,
    # which left every other caller holding that trap.
    if isinstance(raw_numbers, str):
        raw_numbers = re.split(r'[\s,;]+', raw_numbers)

    invalid, seen, wanted = [], set(), []
    for raw in raw_numbers or []:
        text = str(raw or '').strip()
        if not text:
            continue
        normalized = format_phone_for_whatsapp(text)
        # Meta needs a country code, and phone_match_variants cannot invent one.
        if not normalized or not normalized.isdigit() or len(normalized) < 10:
            invalid.append(text)
            continue
        if normalized in seen:
            continue
        seen.add(normalized)
        wanted.append(normalized)

    if not wanted:
        return {
            'enrolled_count': 0, 'skipped_count': 0,
            'created_count': 0, 'invalid': invalid,
        }

    variants = set()
    for number in wanted:
        variants.update(phone_match_variants(number))
    existing = list(
        Lead.objects.filter(workspace_id=campaign.workspace_id).filter(
            Q(phone__in=variants) | Q(whatsapp_phone__in=variants)
        )
    )
    by_number = {}
    for lead in existing:
        for variant in phone_match_variants(lead.whatsapp_number or ''):
            by_number.setdefault(format_phone_for_whatsapp(variant) or variant, lead)

    lead_ids, created = [], 0
    for number in wanted:
        lead = by_number.get(number)
        if lead is None:
            # `number` is Meta's wire format — digits, no plus. Every other
            # path stores the E.164 form, and a workspace holding both shapes
            # reads as two different numbers in exports and in the UI.
            stored = f'+{number}'
            lead = Lead.objects.create(
                workspace_id=campaign.workspace_id,
                person=Person.objects.create(full_name=stored, primary_phone=stored),
                phone=stored,
                source='manual',
            )
            created += 1
        lead_ids.append(str(lead.id))

    result = manual_enroll_leads(
        campaign.workspace_id, campaign, lead_ids, user=user,
    )
    result['created_count'] = created
    result['invalid'] = invalid
    return result
