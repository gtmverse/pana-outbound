import logging
from django.dispatch import receiver
from .signals import form_submitted, rsvp_accepted

logger = logging.getLogger(__name__)


def _enroll_in_event_scheduled_campaigns(lead, workspace, event):
    """Shared by both signal handlers below — same trigger_type, same guard."""
    if not event:
        return
    from .services.campaign_enrollment import enroll_lead_in_campaigns

    enroll_lead_in_campaigns(lead, workspace, event, 'event_scheduled')


def _lead_for_invite(invite):
    """The lead behind an invitation's number, or None.

    Matches `whatsapp_phone` as well as `phone`. Only `phone` was checked, but
    the form asks for a WhatsApp number separately precisely because it is often
    a different handset — somebody who gave only that has `phone` empty, so this
    lookup never found them. On an accept that produced a second Lead for a
    person already on file; on a decline the handler simply returned and the
    decline was discarded, leaving them enrolled in a campaign they had just
    turned down.

    Same shape the rest of the app resolves a WhatsApp number with — see
    campaign_enrollment.enroll_phone_numbers and opt_out._matching_leads.
    """
    from django.db.models import Q

    from apps.leads.models import Lead
    from apps.whatsapp.utils import phone_match_variants

    # Every stored form of the number — an exact compare missed rows saved
    # without a country code.
    variants = phone_match_variants(invite.phone)
    if not variants:
        return None

    return Lead.objects.filter(
        Q(phone__in=variants) | Q(whatsapp_phone__in=variants),
        workspace=invite.event.workspace,
    ).order_by('-captured_at').first()


@receiver(form_submitted)
def log_form_submitted(sender, submission, lead, **kwargs):
    logger.info(f"Signal form_submitted received for lead: {lead.id} on submission: {submission.id}")
    from .services.campaign_enrollment import enroll_lead_in_campaigns
    # Enroll in form_submitted campaigns
    enroll_lead_in_campaigns(lead, submission.form.workspace, submission.event, 'form_submitted')
    # Also enroll in event_scheduled campaigns
    _enroll_in_event_scheduled_campaigns(lead, submission.form.workspace, submission.event)


def attendee_for_accepted_invite(invite):
    """The lead that makes an accepted invitation an attendance of this event.

    Accepting is the person saying they are coming, so from here on they are an
    attendee: on the list, counted, and holding a pass they can be checked in
    with. A Lead is per person per event — Person is the shared identity — so
    that means a Lead against *this* event.

    It only worked for strangers before. Somebody already in Contacts had their
    existing Lead reused, and that Lead belongs to whatever event first brought
    them in, so accepting left them attached to an event months in the past: no
    pass, absent from the attendee list, and uncountable at the door. The people
    it failed for were the returning ones — exactly who an RSVP campaign is aimed
    at, since that audience is picked out of Contacts.
    """
    from apps.leads.models import Lead, Person

    existing = _lead_for_invite(invite)
    if existing and str(existing.event_id) == str(invite.event_id):
        return existing

    person = existing.person if existing else None
    if person is None:
        person, _ = Person.objects.get_or_create(
            primary_phone=invite.phone,
            defaults={
                'full_name': invite.name or "",
                'primary_email': invite.email,
            },
        )

    # A second accept, or an accept after they were added some other way.
    already_here = Lead.objects.filter(
        person=person, event_id=invite.event_id,
    ).first()
    if already_here:
        return already_here

    first_name, *last_name_parts = (invite.name or "").split(" ", 1)
    last_name = last_name_parts[0] if last_name_parts else ""

    lead = Lead.objects.create(
        workspace=invite.event.workspace,
        event=invite.event,
        person=person,
        # What we already hold about them beats what the invitation carries —
        # the invite may be just a number, while their Contacts row has the name
        # and email they gave last time.
        phone=(existing.phone if existing else None) or invite.phone,
        email=(existing.email if existing else None) or invite.email,
        first_name=(existing.first_name if existing else None) or first_name,
        last_name=(existing.last_name if existing else None) or last_name,
        whatsapp_phone=(existing.whatsapp_phone if existing else '') or '',
        # Carried, not reset: somebody who told us to stop must stay stopped,
        # whichever event they are now attending.
        whatsapp_opt_out=existing.whatsapp_opt_out if existing else False,
        status='qualified',
        source='pre_event_signal',
        # How they joined *this* event, which is what decides whether they get a
        # check-in pass. Without it the pass endpoint answers "unavailable", the
        # confirmation goes out with no image, and Meta rejects the message
        # outright — its template header is an image and an image is required.
        event_lead_source='whatsapp_rsvp',
    )
    logger.info(
        "RSVP accepted: lead %s now attending event %s (person %s)",
        lead.id, invite.event_id, person.id,
    )
    return lead


@receiver(rsvp_accepted)
def log_rsvp_accepted(sender, invite, **kwargs):
    logger.info(f"Signal rsvp_accepted received for invite: {invite.id}")

    lead = attendee_for_accepted_invite(invite)

    # NOTE: intentionally NOT auto-enrolling into other 'rsvp_accepted'-trigger
    # campaigns here. Those campaigns' own step 1 sends an event_invitation —
    # auto-firing on *any* accepted invite for this event would re-invite
    # someone who already just accepted. 'rsvp_accepted' campaigns are
    # manual-enrollment only (see manual_enroll_leads); this signal only
    # unlocks enrollments already waiting on this specific invite below.

    # Enroll in event_scheduled campaigns
    _enroll_in_event_scheduled_campaigns(lead, invite.event.workspace, invite.event)

    # Unlock paused enrollments waiting on 'rsvp_accepted'
    from apps.whatsapp.models.campaign import WhatsAppCampaignEnrollment
    from django.utils import timezone
    now = timezone.now()
    
    # Matched on the person, not the one lead. A Lead is per event, so somebody
    # invited out of Contacts is enrolled under the lead that first brought them
    # in, while accepting gives them a second lead for the event they just said
    # yes to. Keying the unlock to the lead this handler ends up holding left
    # the enrolment — attached to the other one — waiting for a reply that had
    # already arrived.
    paused_enrollments = WhatsAppCampaignEnrollment.objects.filter(
        lead__person_id=lead.person_id,
        status='waiting_for_condition',
    ).select_related('campaign')

    from apps.whatsapp.utils import compute_step_send_time

    for enrollment in paused_enrollments:
        # Only what this invitation actually answers: accepting one event says
        # nothing about an invitation to another.
        if str(enrollment.campaign.event_id) != str(invite.event_id):
            continue
        step = enrollment.campaign.steps.filter(step_order=enrollment.current_step_order).first()
        if step and step.wait_for_condition == 'rsvp_accepted':
            # Same scheduling the scheduler itself uses. This counted the raw
            # delay forward from the RSVP and ignored delay_anchor, so a step
            # set to "2 hours before the event" was released two hours after
            # somebody accepted — which, for anyone accepting early, is weeks
            # before the event it was meant to precede.
            enrollment.status = 'active'
            enrollment.next_send_at = compute_step_send_time(
                step, now, enrollment.campaign.event,
            )
            # Point it at the lead that is actually attending this event. It was
            # enrolled under whichever lead the organiser picked out of Contacts,
            # which belongs to some earlier event — and everything downstream
            # reads the enrolment's lead. Left alone, the confirmation looked up
            # a pass on the wrong event, found none, and Meta rejected the whole
            # message: its template header is an image, and an image is not
            # optional.
            enrollment.lead = lead
            enrollment.save(update_fields=['status', 'next_send_at', 'lead'])
            logger.info(f"Unlocked paused enrollment {enrollment.id} for lead {lead.id}")


from .signals import rsvp_declined

@receiver(rsvp_declined)
def log_rsvp_declined(sender, invite, **kwargs):
    logger.info(f"Signal rsvp_declined received for invite: {invite.id}")

    lead = _lead_for_invite(invite)

    if not lead:
        # Nothing to cancel, but worth saying so: before whatsapp_phone was
        # matched this was reached for anyone who gave only a WhatsApp number,
        # and their decline was dropped in silence.
        logger.warning(
            f"RSVP decline for invite {invite.id} matched no lead "
            f"— nothing was cancelled."
        )
        return


    from apps.whatsapp.models.campaign import WhatsAppCampaignEnrollment
    
    # Same reason as the accept handler: the enrolment may sit on a different
    # lead of the same person, because a Lead is per event.
    paused_enrollments = WhatsAppCampaignEnrollment.objects.filter(
        lead__person_id=lead.person_id,
        status='waiting_for_condition',
    ).select_related('campaign')

    for enrollment in paused_enrollments:
        if str(enrollment.campaign.event_id) != str(invite.event_id):
            continue
        step = enrollment.campaign.steps.filter(step_order=enrollment.current_step_order).first()
        if step and step.wait_for_condition == 'rsvp_accepted':
            enrollment.status = 'cancelled'
            enrollment.save(update_fields=['status'])
            logger.info(f"Cancelled paused enrollment {enrollment.id} for lead {lead.id} due to RSVP decline")
