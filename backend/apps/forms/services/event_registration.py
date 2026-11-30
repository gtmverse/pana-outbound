"""Event registration lifecycle for form submissions (free and paid)."""

from __future__ import annotations

import logging
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from apps.forms.models import Form, FormSubmission
    from apps.leads.models import Lead
    from apps.workspaces.models import Workspace

logger = logging.getLogger(__name__)


class FormRegistrationStatus:
    """Submission-level registration state (gates lead conversion and pass issuance)."""

    CONFIRMED = "confirmed"
    AWAITING_PAYMENT = "awaiting_payment"
    PAYMENT_FAILED = "payment_failed"
    CANCELLED = "cancelled"

    CHOICES = (
        (CONFIRMED, "Confirmed"),
        (AWAITING_PAYMENT, "Awaiting payment"),
        (PAYMENT_FAILED, "Payment failed"),
        (CANCELLED, "Cancelled"),
    )


def form_requires_payment_confirmation(form: "Form") -> bool:
    """True when the form defers registration until payment succeeds."""
    return bool((form.settings or {}).get("paid_registration"))


def registration_mode(form: "Form") -> str:
    return str((form.settings or {}).get("registration_mode") or "open").strip().lower()


def should_issue_registration_pass(form: "Form") -> bool:
    """Whether submit should issue attendee pass + registration email."""
    mode = registration_mode(form)
    if mode == "approval_required":
        return False
    if form_requires_payment_confirmation(form):
        return False
    return True


def initial_registration_status(form: "Form") -> str:
    if form_requires_payment_confirmation(form):
        return FormRegistrationStatus.AWAITING_PAYMENT
    return FormRegistrationStatus.CONFIRMED


def registration_is_confirmed(submission: "FormSubmission") -> bool:
    status = (submission.registration_status or FormRegistrationStatus.CONFIRMED).strip()
    return status == FormRegistrationStatus.CONFIRMED


def confirm_submission_registration(submission: "FormSubmission") -> None:
    """Mark a submission as paid/confirmed (e.g. payment webhook or staff override)."""
    if submission.registration_status != FormRegistrationStatus.CONFIRMED:
        submission.registration_status = FormRegistrationStatus.CONFIRMED
        submission.save(update_fields=["registration_status"])


def mark_submission_payment_failed(submission: "FormSubmission") -> None:
    submission.registration_status = FormRegistrationStatus.PAYMENT_FAILED
    submission.save(update_fields=["registration_status"])


def mark_submission_payment_cancelled(submission: "FormSubmission") -> None:
    submission.registration_status = FormRegistrationStatus.CANCELLED
    submission.save(update_fields=["registration_status"])


def _register_owned_event_participant(lead, form, submission):
    """Create the hosting attendee record for owned events; never breaks registration."""
    try:
        from apps.events.services.hosting import (
            event_is_owned,
            register_participant_for_lead,
        )

        event = lead.event
        if not event_is_owned(event):
            return None
        return register_participant_for_lead(
            lead,
            event=event,
            form=form,
            submission=submission,
        )
    except Exception:
        logger.exception("Owned-event participant sync failed for lead %s", lead.id)
        return None


def finalize_event_registration(
    form: "Form",
    submission: "FormSubmission",
    *,
    workspace: "Workspace",
    captured_by=None,
    send_email: bool = True,
) -> tuple["Lead | None", dict]:
    """
    After registration is confirmed: convert to lead (when configured) and issue pass.

    Returns (lead, attendee_pass_payload). Skips lead/pass work when status is not confirmed.
    """
    if not registration_is_confirmed(submission):
        return None, {}

    from .submission_to_lead import maybe_auto_convert_submission

    lead = maybe_auto_convert_submission(form, submission)
    if not lead and submission.converted_to_lead and submission.lead_id:
        lead = submission.lead

    # Owned events also keep an attendee record that decides the seat. Someone
    # who lands on the waitlist or still needs approval does not get a pass yet.
    seat_confirmed = True
    if lead and lead.event_id:
        participant = _register_owned_event_participant(lead, form, submission)
        if participant is not None:
            seat_confirmed = participant.status in ("registered", "checked_in")

    pass_payload: dict = {}
    if lead and lead.event_id and seat_confirmed and should_issue_registration_pass(form):
        from apps.leads.services.attendee_pass import issue_attendee_pass_for_lead

        pass_payload = issue_attendee_pass_for_lead(
            lead,
            workspace=workspace,
            send_email=send_email,
        )

    # Sequence journey: exit invite/intent drips → enroll registered sequences.
    # Covers new registrants and recaptured pre-event-signal leads.
    if lead and lead.event_id:
        try:
            from apps.email_campaigns.services.enrollment import (
                handle_lead_event_registered,
            )

            handle_lead_event_registered(lead)
        except Exception:
            logger.exception(
                'Sequence registration transition failed for lead %s',
                lead.id,
            )

    return lead, pass_payload


def confirm_and_finalize_event_registration(
    form: "Form",
    submission: "FormSubmission",
    *,
    workspace: "Workspace",
    captured_by=None,
    send_email: bool = True,
) -> tuple["Lead | None", dict]:
    """Confirm payment (or staff approval) then convert + issue pass."""
    confirm_submission_registration(submission)
    lead, pass_payload = finalize_event_registration(
        form,
        submission,
        workspace=workspace,
        captured_by=captured_by,
        send_email=send_email,
    )

    # This is where an approval-required or paid registration becomes real, so
    # it is where WhatsApp starts. The public submit view holds those two back —
    # telling somebody their registration is confirmed while the organiser has
    # not looked at it yet is a promise the rest of the system does not make.
    # Enrolling again is harmless: the enrolment is unique per campaign and
    # lead, so a second approval finds the row already there.
    if lead and getattr(lead, 'whatsapp_number', None):
        try:
            from apps.whatsapp.signals import form_submitted as wa_form_submitted

            wa_form_submitted.send(
                sender=confirm_and_finalize_event_registration,
                submission=submission,
                lead=lead,
            )
        except Exception:
            logger.exception(
                'WhatsApp enrolment failed for lead %s after the registration '
                'was confirmed', lead.id,
            )

    return lead, pass_payload
