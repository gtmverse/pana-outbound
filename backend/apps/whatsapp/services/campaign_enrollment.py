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

#: Rows per INSERT when enrolling an audience. An event-sized add is thousands
#: of rows, and Django sends bulk_create as one statement unless told otherwise.
BULK_BATCH_SIZE = 500


def ensure_event_invitations_for_leads(campaign: WhatsAppCampaign, leads) -> int:
    """
    Bulk equivalent of ensure_event_invitation_for_lead.

    The per-lead version re-ran the step check and an invitation lookup for every
    lead, so adding 500 people cost ~1500 queries before a single message was
    scheduled. This does three, regardless of how many leads there are.
    """
    # The invitation is for the campaign's event, so the lead's own event has
    # no say in whether one is needed — and an RSVP audience is picked out of
    # Contacts, where most people are attached to some other event or none.
    # Requiring lead.event_id here meant those contacts got no invitation at
    # all, and step 1 then had nothing to send.
    leads = [lead for lead in leads if lead.whatsapp_number]
    if not leads:
        return 0
    if not campaign.steps.filter(template_type='event_invitation').exists():
        return 0

    from apps.events.models.invitation import EventInvitation
    from apps.whatsapp.utils import format_phone_for_whatsapp, phone_match_variants

    # One query for every phone shape these leads might already be stored under.
    wanted = set()
    for lead in leads:
        wanted.update(phone_match_variants(lead.whatsapp_number))
    existing = set(
        EventInvitation.objects.filter(
            event_id=campaign.event_id, phone__in=wanted,
        ).values_list('phone', flat=True)
    )

    to_create = []
    claimed = set()
    for lead in leads:
        if existing & set(phone_match_variants(lead.whatsapp_number)):
            continue
        phone = format_phone_for_whatsapp(lead.whatsapp_number) or lead.whatsapp_number
        if phone in claimed:
            continue
        claimed.add(phone)
        name = lead.display_name or f"{lead.first_name} {lead.last_name}".strip() or phone
        to_create.append(EventInvitation(
            event_id=campaign.event_id,
            phone=phone,
            name=name,
            status='invited',
        ))

    if to_create:
        # Batched: one 10,000-row INSERT is a single statement large enough to
        # run into the driver's bind-parameter ceiling, and it holds a lock for
        # as long as it takes.
        EventInvitation.objects.bulk_create(
            to_create, ignore_conflicts=True, batch_size=BULK_BATCH_SIZE,
        )
    return len(to_create)


def ensure_event_invitation_for_lead(campaign: WhatsAppCampaign, lead) -> None:
    """
    send_event_invitation_task only looks up an EventInvitation by
    (event_id, phone) — it never creates one (apps/whatsapp/tasks.py
    around line 517). If the campaign has an event_invitation step,
    make sure one exists so that step doesn't silently no-op.
    """
    if not campaign.steps.filter(template_type='event_invitation').exists():
        return
    if not campaign.event_id or not lead.whatsapp_number:
        return

    from apps.events.models.invitation import EventInvitation
    from apps.whatsapp.utils import format_phone_for_whatsapp, phone_match_variants

    name = lead.display_name or f"{lead.first_name} {lead.last_name}".strip() or lead.whatsapp_number

    # Reuse a row saved under any older phone format before creating a new one,
    # otherwise the same person gets a second invitation (and the newer one wins
    # the last_message_id lookup, orphaning the first).
    existing = EventInvitation.objects.filter(
        event_id=campaign.event_id,
        phone__in=phone_match_variants(lead.whatsapp_number),
    ).first()
    if existing:
        return

    EventInvitation.objects.get_or_create(
        event_id=campaign.event_id,
        phone=format_phone_for_whatsapp(lead.whatsapp_number) or lead.whatsapp_number,
        defaults={'name': name, 'status': 'invited'},
    )


def halt_enrollment_after_failed_invitation(log_entry) -> bool:
    """Stop an enrollment left waiting on an invitation that never arrived.

    Step 1 is dispatched, the enrollment moves on to the RSVP gate, and only
    later does Meta's status webhook say the message was never delivered — a
    marketing-category cap, a block, an invalid number. By then the person is
    parked in waiting_for_condition for a reply to a message they never saw:
    nothing retries it, nothing expires it inside the stale-waiting window, and
    the audience tab shows them sitting there as though the invite had landed.

    Only the invitation does this. A later step failing leaves the sequence able
    to carry on, so it is not this function's business.

    Returns True when an enrollment was actually halted.
    """
    from apps.whatsapp.utils import phone_match_variants

    if log_entry.template_name != 'event_invitation' or not log_entry.campaign_id:
        return False

    variants = phone_match_variants(log_entry.recipient_phone)
    enrollment = WhatsAppCampaignEnrollment.objects.filter(
        Q(lead__phone__in=variants) | Q(lead__whatsapp_phone__in=variants),
        campaign_id=log_entry.campaign_id,
        status__in=('active', 'waiting_for_condition'),
    ).first()
    if enrollment is None:
        return False

    enrollment.status = 'failed'
    enrollment.next_send_at = None
    enrollment.save(update_fields=['status', 'next_send_at'])
    logger.info(
        f"Halted enrollment {enrollment.id}: its event_invitation was not "
        f"delivered ({log_entry.error_message or 'no reason given'})"
    )
    return True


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

    Counting rather than halting: a failed reminder should not cancel a
    thank-you that would still reach them. The count is what lets 'completed'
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


def numbers_already_messaged(event_id, template_name) -> set:
    """Numbers this event's sweep has already reached, in Meta's wire format.

    The sweeps catch an event by asking whether its trigger time falls inside a
    lookback window, so widening that window for safety means the same people
    are dispatched again on the next tick. The per-message idempotency check
    would stop each one, but only after a task had been queued for every lead —
    ten thousand of them, several times over. This makes the repeat passes cost
    one query instead.
    """
    from apps.whatsapp.models import WhatsAppMessageLog
    from apps.whatsapp.utils import format_phone_for_whatsapp

    done = WhatsAppMessageLog.objects.filter(
        event_id=event_id,
        campaign_id=None,
        template_name=template_name,
        status__in=(
            WhatsAppMessageLog.MessageStatus.SENT,
            WhatsAppMessageLog.MessageStatus.DELIVERED,
            WhatsAppMessageLog.MessageStatus.READ,
        ),
    ).values_list('recipient_phone', flat=True)
    return {key for key in (format_phone_for_whatsapp(p or '') for p in done) if key}


def leads_a_campaign_will_message(event_id, template_type) -> set:
    """Lead ids an active campaign on this event sends `template_type` to.

    The event-level reminder and thank-you sweeps predate campaigns and still
    message every qualified lead on the event. A campaign step sends the same
    Meta template, and the message log de-duplicates per campaign — so the
    sweep's campaign-less row and the campaign's own row are two different
    rows, and anyone in both got the message twice. This is the same trap
    the registration confirmation used to fall into as well.

    Per lead, not per event: the sweep also covers attendees who are in no
    campaign at all, and standing the whole sweep down would quietly stop their
    reminder. Someone removed or cancelled is not going to hear from the
    campaign either, so the sweep is still their only source.

    One query, and the caller holds the set — a per-lead check would be 10,000
    queries on an event-sized list.
    """
    return set(
        WhatsAppCampaignEnrollment.objects.filter(
            campaign__event_id=event_id,
            campaign__status='active',
            campaign__steps__template_type=template_type,
            campaign__steps__is_enabled=True,
        ).exclude(
            status__in=('removed', 'cancelled', 'failed'),
        ).values_list('lead_id', flat=True)
    )


def enroll_lead_in_campaigns(lead, workspace, event, trigger_type):
    """
    Enrolls a lead into all active WhatsApp campaigns matching the trigger_type for the given event.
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
        # Scope by the campaign's own event FK. This used to read
        # trigger_conditions['event_id'], which nothing ever writes — so the
        # check never fired and a submission on one event enrolled the lead into
        # every other event's campaign too.
        if campaign.event_id and event and str(campaign.event_id) != str(event.id):
            continue

        try:
            # We use transaction.atomic to catch IntegrityError from the unique constraint
            # if the lead is already enrolled.
            with transaction.atomic():
                # Shared with the bulk paths so the first step's full delay and
                # its delay_anchor are honoured. The inline version here only
                # read delay_minutes, dropping days/hours and the anchor, and
                # left next_send_at NULL when delay_minutes was None — which the
                # scheduler filters on, so those enrollments never sent at all.
                step_order, next_send_at = _get_next_send_at(campaign)
                if step_order is None:
                    logger.warning(f"Campaign {campaign.id} has no steps. Skipping enrollment.")
                    continue

                ensure_event_invitation_for_lead(campaign, lead)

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
    return first_step.step_order, compute_step_send_time(
        first_step, timezone.now(), campaign.event,
    )


#: Set on a campaign's audience_filter by the RSVP builder. The shared email
#: audience machinery ignores keys it does not know, so this rides along
#: harmlessly and is applied here instead.
EXCLUDE_REGISTERED_KEY = 'exclude_registered'


def drop_people_already_registered(qs, campaign):
    """Take the event's registrants out of an invitation audience.

    An invitation asks someone whether they are coming. Sending it to a person
    who already filled the registration form asks a question they have answered,
    and is the single most common way an invite list embarrasses its sender.
    """
    from apps.forms.models import FormSubmission

    if not campaign.event_id:
        return qs
    registered = FormSubmission.objects.filter(
        event_id=campaign.event_id, lead__isnull=False,
    ).values_list('lead_id', flat=True)
    return qs.exclude(id__in=registered)


def enroll_audience_for_campaign(campaign: WhatsAppCampaign, audience_filter: dict, limit: int = None, user=None) -> dict:
    """Bulk enroll leads matching an audience filter, excluding those already enrolled or missing a phone."""
    qs = build_audience_queryset(
        campaign.workspace_id,
        audience_filter,
        require_consent=False, # WhatsApp uses opt_out
        channel='whatsapp',
        user=user,
    ).order_by('created_at')

    # The audience filter is workspace-wide, but a WhatsApp campaign always
    # belongs to one event and every message it sends is about that event.
    # Without this, a broad filter enrolled people with no connection to it.
    if campaign.event_id:
        qs = qs.filter(event_id=campaign.event_id)

    # Enforce WhatsApp specific conditions
    # Either number is enough — someone who gave only a WhatsApp number has an
    # empty `phone`, and the old filter dropped them entirely.
    qs = qs.filter(Q(phone__gt='') | Q(whatsapp_phone__gt='')).exclude(whatsapp_opt_out=True)

    if (audience_filter or {}).get(EXCLUDE_REGISTERED_KEY):
        qs = drop_people_already_registered(qs, campaign)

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

    pending_invites = []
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

        pending_invites.append(lead)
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

    ensure_event_invitations_for_leads(campaign, pending_invites)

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

    # Invitations are created in one pass rather than per lead — this loop used
    # to fire three queries per person.
    ensure_event_invitations_for_leads(
        campaign,
        [leads_by_id[lid] for lid in valid_lead_ids if lid not in already_enrolled],
    )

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

def submitted_form_for_event(campaign) -> Q:
    """Leads who actually submitted one of this event's forms.

    Membership is the submission itself, not the lead's `source`: source is a
    guess about where someone came from, while a FormSubmission row against
    this event is the record of them filling the form in.

    Which template the form was built from is deliberately not consulted. It
    used to be: the Meetup RSVP templates were excluded here, while the signal
    that enrols people as they submit never looked at the template at all. The
    same person, on the same form, was enrolled or not depending only on whether
    the campaign happened to be active when they filled it in — and an organiser
    who collected RSVPs first and switched the campaign on afterwards reached
    none of them, with no error to say so.

    From the visitor's side there is one form on one landing page. Submitting it
    is them saying they are coming; the template an organiser started from is not
    something they can see or are governed by.
    """
    return Q(form_submissions__event_id=campaign.event_id)


#: How each trigger narrows the event's people, as callables because the rule
#: depends on the campaign's event. Anything not listed matches the whole event
#: — that is the honest answer for triggers with no lead-side marker.
#:
#: rsvp_accepted is deliberately absent: its first step is the invitation, so
#: its audience is people who have *not* registered yet. Narrowing it to form
#: submitters would mean only inviting people who already said yes.
TRIGGER_LEAD_FILTERS = {
    'form_submitted': lambda campaign: submitted_form_for_event(campaign),
}

#: How wide an rsvp_accepted audience reaches. Anything else means this event.
AUDIENCE_SCOPE_ALL = 'all'





def audience_is_whole_contact_list(campaign) -> bool:
    """True when the audience is picked from Contacts rather than derived."""
    return campaign.trigger_type == 'rsvp_accepted'




def get_campaign_preview_leads(campaign, *, scope=None):
    """
    Returns a queryset of leads eligible for enrollment, annotated with
    `is_enrolled` and `preview_status`.

    `scope` only applies to an rsvp_accepted campaign, whose audience is chosen
    from Contacts rather than derived from the event: AUDIENCE_SCOPE_ALL widens
    it to every contact in the workspace, anything else keeps it to this event.
    """
    from django.db.models import Exists, OuterRef, Case, When, Value, CharField, Q

    if not campaign.event_id:
        return Lead.objects.none()

    # Someone who was removed is not in the campaign any more — they should read
    # as addable again, not sit there marked "Yes".
    enrolled = WhatsAppCampaignEnrollment.objects.filter(
        campaign=campaign, lead=OuterRef('pk')
    ).exclude(status='removed')

    if audience_is_whole_contact_list(campaign):
        # An invitation is for people who have not registered yet, so this list
        # is the Contacts list, unfiltered — the organiser picks from it.
        if scope == AUDIENCE_SCOPE_ALL:
            qs = Lead.objects.filter(workspace_id=campaign.workspace_id)
        else:
            # Anyone already in the campaign stays listed whatever the scope.
            # This audience is picked by phone number out of Contacts, so the
            # lead behind it need not be attached to this event — and an
            # enrolled person missing from "In this campaign" reads as the add
            # having silently failed.
            member_ids = WhatsAppCampaignEnrollment.objects.filter(
                campaign=campaign,
            ).exclude(status='removed').values_list('lead_id', flat=True)
            qs = Lead.objects.filter(
                Q(event_id=campaign.event_id) | Q(id__in=member_ids),
                workspace_id=campaign.workspace_id,
            )
    else:
        qs = Lead.objects.filter(event_id=campaign.event_id)
        build_filter = TRIGGER_LEAD_FILTERS.get(campaign.trigger_type)
        if build_filter is not None:
            # Anyone already enrolled stays visible even if they no longer match
            # the rule — otherwise they vanish from the list while still being
            # messaged.
            qs = qs.filter(
                build_filter(campaign)
                | Q(whatsapp_campaign_enrollments__campaign=campaign)
            )

    return qs.distinct().annotate(
        is_enrolled=Exists(enrolled),
        preview_status=Case(
            When(whatsapp_opt_out=True, then=Value('Skipped - opted out')),
            # `whatsapp_phone` alone decides this, because Lead.whatsapp_number
            # reads that column alone. It used to accept either number, which
            # was right while a tickbox under the phone field could promote a
            # phone number to the WhatsApp one. With that tickbox gone the two
            # rules disagreed: somebody who gave only a phone number was shown a
            # green "Ready", counted in the "Add all" button, and then refused
            # by enroll_lead_in_campaigns — the screen said fine, the engine
            # said no, and nothing reconciled them.
            #
            # They stay in the list rather than being filtered out of it. "These
            # twelve registered but gave no WhatsApp number" is the thing worth
            # knowing; dropping them would hide the form that needs fixing.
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
    """Add people to an RSVP campaign by phone number alone.

    The List and Manual pickers both work off Contacts, so neither could reach
    someone who is not a contact yet — which is most of an invite list. This
    takes the numbers as typed, reuses whoever is already on file, and creates a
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
                event_id=campaign.event_id,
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
