"""What a campaign achieved, as opposed to what it did.

The analytics panel counted activity — messages sent, delivered, read, and the
enrolment pipeline. All of it true, none of it an answer to the only question an
organiser actually has:

    "I spent time and money on WhatsApp. Did it fill my event?"

"500 sent, 400 read" is not that answer. This adds the outcomes: who asked to be
left alone, who said yes or no to the invitation, and — the one that matters —
how many of the people we messaged went on to register.
"""

from __future__ import annotations

from django.db.models import Exists, OuterRef


def _campaign_phones(enrollments) -> set:
    """Normalised WhatsApp numbers of everyone in this campaign.

    Invitations are created by ensure_event_invitations_for_leads in Meta's wire
    format, and this normalises the lead side the same way, so the two match
    without needing per-row variant expansion.
    """
    from apps.whatsapp.utils import format_phone_for_whatsapp

    numbers = set()
    for phone, whatsapp_phone in enrollments.values_list(
        'lead__phone', 'lead__whatsapp_phone',
    ):
        key = format_phone_for_whatsapp(whatsapp_phone or phone or '')
        if key:
            numbers.add(key)
    return numbers


def rsvp_outcomes(campaign, enrollments) -> dict:
    """Invitation replies from the people this campaign messaged.

    Scoped to the campaign's own audience rather than the whole event, so a
    second campaign on the same event does not report the first one's replies.
    """
    from apps.events.models.invitation import EventInvitation

    empty = {'accepted': 0, 'declined': 0, 'registered': 0, 'no_response': 0}
    if not campaign.event_id:
        return empty

    phones = _campaign_phones(enrollments)
    if not phones:
        return empty

    counts = dict(empty)
    for status in EventInvitation.objects.filter(
        event_id=campaign.event_id, phone__in=phones,
    ).values_list('status', flat=True):
        if status in counts:
            counts[status] += 1
        else:
            # 'invited' and anything else means they have not answered.
            counts['no_response'] += 1
    return counts


def registration_outcome(campaign, enrollments) -> dict:
    """How many of the messaged people registered afterwards.

    Attribution is by timing: a form submission for this event dated after the
    person was enrolled. That is a correlation, not proof the message caused it
    — somebody may have registered from an email the same afternoon. It is
    reported as "registered after being messaged" rather than "registrations
    driven by WhatsApp" for exactly that reason.

    Submissions from *before* enrolment are excluded, otherwise a campaign
    aimed at existing registrants would report a 100% conversion rate for
    doing nothing at all.
    """
    from apps.forms.models import FormSubmission

    total = enrollments.count()
    if not campaign.event_id or not total:
        return {'registered_after_message': 0, 'conversion_pct': 0}

    registered = enrollments.filter(
        Exists(
            FormSubmission.objects.filter(
                event_id=campaign.event_id,
                lead_id=OuterRef('lead_id'),
                submitted_at__gte=OuterRef('enrolled_at'),
            )
        )
    ).count()

    return {
        'registered_after_message': registered,
        'conversion_pct': round(registered * 100 / total, 1),
    }


def _phones_with_log(campaign, template, statuses=None) -> set:
    """Normalised numbers this campaign has a log row for, on one template.

    `recipient_phone` is already stored in Meta's wire format, which is what
    `format_phone_for_whatsapp` produces, so the two sides match without
    per-row variant expansion.
    """
    from apps.whatsapp.models.message_log import WhatsAppMessageLog

    qs = WhatsAppMessageLog.objects.filter(campaign=campaign, template_name=template)
    if statuses:
        qs = qs.filter(status__in=statuses)
    return set(qs.values_list('recipient_phone', flat=True))


def _enrollment_ids_by_phone(enrollments, phones, *, present=True) -> list:
    """Enrolment ids whose number is (or is not) in `phones`.

    The stored lead number can be in any older format, so this matches on the
    normalised value rather than trusting the column — same approach as
    `enrollments_for_outcome` takes for RSVP.
    """
    from apps.whatsapp.utils import format_phone_for_whatsapp

    return [
        enrollment_id
        for enrollment_id, phone, whatsapp_phone in enrollments.values_list(
            'id', 'lead__phone', 'lead__whatsapp_phone',
        )
        if (format_phone_for_whatsapp(whatsapp_phone or phone or '') in phones)
        is present
    ]


def _reminder_step_order(campaign):
    """Where the pre-event reminder sits, or None if this campaign has none."""
    from apps.whatsapp.models.campaign import TemplateType

    step = campaign.steps.filter(
        template_type=TemplateType.PRE_EVENT_REMINDER,
    ).only('step_order').first()
    return step.step_order if step else None


def registration_outcomes(campaign, enrollments) -> dict:
    """What a campaign aimed at people who have already registered achieved.

    `registered_after_message` cannot answer this one. A form_submitted campaign
    enrols people *because* they registered, so the submission always predates
    the enrolment by a fraction of a second and the count is structurally zero.
    The question that is actually open is whether the people who registered then
    turned up — and, when they did not, whether this campaign is why.

    - `attended`      did they come through the door
    - `pass_delivered` did the confirmation carrying their QR pass arrive
    - `reminder_missed` whose reminder was dropped because its moment had gone

    The last two explain the first: poor attendance with poor delivery is a
    messaging problem, poor attendance with good delivery is a demand problem,
    and those want opposite responses.
    """
    from apps.leads.models.activity import LeadActivity
    from apps.whatsapp.models.campaign import TemplateType
    from apps.whatsapp.models.message_log import WhatsAppMessageLog

    total = enrollments.count()
    empty = {
        'attended': 0,
        'attendance_pct': 0,
        'checkin_recorded': False,
        'pass_delivered': 0,
        'reminder_missed': 0,
    }
    if not campaign.event_id or not total:
        return empty

    event_id = str(campaign.event_id)
    checkins = LeadActivity.objects.filter(
        action='event_checkin', changes__event_id=event_id,
    )

    attended = enrollments.filter(
        Exists(checkins.filter(lead_id=OuterRef('lead_id')))
    ).count()

    # Whether *this event* records check-ins at all. Without it the tile repeats
    # the mistake the RSVP tiles made on a registration campaign: an organiser
    # who never scans anybody in would read a hard 0 as "nobody came".
    checkin_recorded = checkins.exists()

    delivered = _phones_with_log(
        campaign,
        TemplateType.REGISTRATION_CONFIRMATION,
        statuses=[
            WhatsAppMessageLog.MessageStatus.DELIVERED,
            WhatsAppMessageLog.MessageStatus.READ,
        ],
    )
    pass_delivered = len(_enrollment_ids_by_phone(enrollments, delivered))

    return {
        'attended': attended,
        'attendance_pct': round(attended * 100 / total, 1),
        'checkin_recorded': checkin_recorded,
        'pass_delivered': pass_delivered,
        'reminder_missed': _missed_reminders(campaign, enrollments).count(),
    }


def _missed_reminders(campaign, enrollments):
    """Enrolments that went past the reminder without one being sent.

    A reminder whose moment has passed is skipped, not sent late, and the
    sequence moves on (see step_window_missed). Until now that only existed as
    a log line — nothing counted it, so "3 days before" on an event two days
    away failed silently. Inferred from the absence of a log row rather than a
    new column: the log is already unique per campaign, number and template.

    Somebody who opted out is not counted; they did not miss the reminder, they
    asked for it to stop.
    """
    from django.db.models import Q

    from apps.whatsapp.models.campaign import TemplateType

    reminder_order = _reminder_step_order(campaign)
    if reminder_order is None:
        return enrollments.none()

    past_it = enrollments.filter(
        Q(status='completed') | Q(current_step_order__gt=reminder_order),
    ).exclude(status='unsubscribed')

    sent = _phones_with_log(campaign, TemplateType.PRE_EVENT_REMINDER)
    missed_ids = _enrollment_ids_by_phone(past_it, sent, present=False)
    return enrollments.filter(id__in=missed_ids)


def build_campaign_outcomes(campaign, enrollments) -> dict:
    """The outcome block for the analytics endpoint."""
    opted_out = enrollments.filter(status='unsubscribed').count()

    outcomes = {
        'opted_out': opted_out,
        'rsvp': rsvp_outcomes(campaign, enrollments),
    }
    outcomes.update(registration_outcome(campaign, enrollments))
    # Both sets are always returned; which of them is worth showing is the
    # panel's call, and it makes it from the trigger.
    outcomes.update(registration_outcomes(campaign, enrollments))
    return outcomes


#: The outcomes a person can be listed under. A number on its own is not
#: something anyone can act on — "17 registered" is interesting, "these 17
#: people" is what a sales team picks up the phone about.
OUTCOME_KEYS = (
    'registered',
    'opted_out',
    'rsvp_accepted',
    'rsvp_declined',
    'rsvp_no_response',
    'attended',
    'pass_delivered',
    'reminder_missed',
)


def _rsvp_phone_subset(campaign, enrollments, statuses, *, invert=False):
    """Normalised numbers whose invitation is (or is not) in `statuses`."""
    from apps.events.models.invitation import EventInvitation
    from apps.whatsapp.utils import format_phone_for_whatsapp

    phones = _campaign_phones(enrollments)
    if not campaign.event_id or not phones:
        return set()

    matched = {
        format_phone_for_whatsapp(phone) or phone
        for phone in EventInvitation.objects.filter(
            event_id=campaign.event_id,
            phone__in=phones,
            status__in=statuses,
        ).values_list('phone', flat=True)
    }
    if not invert:
        return matched

    # "No response" means invited and still unanswered — not "never invited",
    # which would sweep in everybody the campaign has not reached yet.
    invited = {
        format_phone_for_whatsapp(phone) or phone
        for phone in EventInvitation.objects.filter(
            event_id=campaign.event_id, phone__in=phones,
        ).values_list('phone', flat=True)
    }
    return invited - matched


def enrollments_for_outcome(campaign, enrollments, outcome: str):
    """The enrolments behind one outcome tile, or None for an unknown key."""
    from django.db.models import Q

    from apps.forms.models import FormSubmission
    from apps.whatsapp.utils import format_phone_for_whatsapp

    if outcome == 'opted_out':
        return enrollments.filter(status='unsubscribed')

    if outcome == 'registered':
        return enrollments.filter(
            Exists(
                FormSubmission.objects.filter(
                    event_id=campaign.event_id,
                    lead_id=OuterRef('lead_id'),
                    submitted_at__gte=OuterRef('enrolled_at'),
                )
            )
        )

    if outcome == 'attended':
        from apps.leads.models.activity import LeadActivity

        if not campaign.event_id:
            return enrollments.none()
        return enrollments.filter(
            Exists(
                LeadActivity.objects.filter(
                    lead_id=OuterRef('lead_id'),
                    action='event_checkin',
                    changes__event_id=str(campaign.event_id),
                )
            )
        )

    if outcome == 'pass_delivered':
        from apps.whatsapp.models.campaign import TemplateType
        from apps.whatsapp.models.message_log import WhatsAppMessageLog

        delivered = _phones_with_log(
            campaign,
            TemplateType.REGISTRATION_CONFIRMATION,
            statuses=[
                WhatsAppMessageLog.MessageStatus.DELIVERED,
                WhatsAppMessageLog.MessageStatus.READ,
            ],
        )
        return enrollments.filter(
            id__in=_enrollment_ids_by_phone(enrollments, delivered),
        )

    if outcome == 'reminder_missed':
        return _missed_reminders(campaign, enrollments)

    rsvp_map = {
        'rsvp_accepted': (('accepted',), False),
        'rsvp_declined': (('declined',), False),
        'rsvp_no_response': (('accepted', 'declined', 'registered'), True),
    }
    if outcome not in rsvp_map:
        return None

    statuses, invert = rsvp_map[outcome]
    wanted = _rsvp_phone_subset(campaign, enrollments, statuses, invert=invert)
    if not wanted:
        return enrollments.none()

    # The stored lead number can be in any older format, so match on the
    # normalised value rather than trusting what is in the column.
    matching_ids = [
        enrollment_id
        for enrollment_id, phone, whatsapp_phone in enrollments.values_list(
            'id', 'lead__phone', 'lead__whatsapp_phone',
        )
        if format_phone_for_whatsapp(whatsapp_phone or phone or '') in wanted
    ]
    return enrollments.filter(id__in=matching_ids)
