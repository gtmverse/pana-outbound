"""
LOCAL/DEV ONLY — demo rows that make the WhatsApp and Email campaign analytics
screens show realistic numbers instead of a wall of zeros.

Seeding enrolments on their own is not enough. The Results tiles read four other
tables: EventInvitation (matched by normalised phone, not by lead id),
FormSubmission (dated *after* the enrolment), LeadActivity check-ins, and the
absence of a WhatsAppMessageLog row for a reminder that was skipped. A seed that
creates only enrolments produces a screen that still reads 0 everywhere and
looks broken.

Every row is tagged `[demo]` (campaigns, sequences, event) or lives on the
demo.test domain (leads), so --wipe can find and remove it again.

Usage (from backend/):
  python manage.py seed_campaign_demo_data --email you@example.com --workspace-id <uuid>
  python manage.py seed_campaign_demo_data --count 50 --wipe
"""

from __future__ import annotations

from datetime import time, timedelta

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from apps.email_campaigns.models.send_log import (
    EmailSendLog,
    SendLogSource,
    SendLogStatus,
)
from apps.email_campaigns.models.sequence import (
    EmailSequence,
    SequenceEnrollment,
    SequenceStatus,
    SequenceStep,
    SequenceTriggerType,
)
from apps.email_campaigns.models.sequence import EnrollmentStatus as EmailEnrollmentStatus
from apps.events.models import Event
from apps.events.models.invitation import EventInvitation
from apps.forms.models import Form, FormSubmission
from apps.leads.models import Lead, Person
from apps.leads.models.activity import LeadActivity
from apps.users.models import User
from apps.whatsapp.models.campaign import (
    CampaignStatus,
    CampaignTriggerType,
    EnrollmentStatus,
    TemplateType,
    WhatsAppCampaign,
    WhatsAppCampaignEnrollment,
    WhatsAppCampaignStep,
)
from apps.whatsapp.models.message_log import WhatsAppMessageLog
from apps.whatsapp.utils import format_phone_for_whatsapp
from apps.workspaces.models import Workspace, WorkspaceMembership

TAG = '[demo]'
LEAD_DOMAIN = 'demo.test'

WA_CAMPAIGN_NAME = f'{TAG} WhatsApp — Product Launch'
EMAIL_SEQUENCE_NAME = f'{TAG} Email — Product Launch'
EVENT_NAME = f'{TAG} Product Launch 2026'
FORM_NAME = f'{TAG} Product Launch registration'

# Proportions rather than fixed counts, so --count other than 50 still produces
# a funnel with nothing at zero. Largest bucket absorbs the rounding remainder.
WA_ENROLLMENT_MIX = (
    (EnrollmentStatus.COMPLETED, 0.44),           # delivered cleanly
    ('completed_with_failures', 0.12),            # completed, but a send failed
    (EnrollmentStatus.ACTIVE, 0.20),
    (EnrollmentStatus.WAITING_FOR_CONDITION, 0.08),
    (EnrollmentStatus.PAUSED, 0.06),
    (EnrollmentStatus.UNSUBSCRIBED, 0.06),
    (EnrollmentStatus.FAILED, 0.04),
)

RSVP_MIX = (
    ('accepted', 0.36),
    ('declined', 0.14),
    ('registered', 0.10),
    ('invited', 0.40),          # these become the "No response" tile
)

EMAIL_ENROLLMENT_MIX = (
    (EmailEnrollmentStatus.COMPLETED, 0.40),
    (EmailEnrollmentStatus.ACTIVE, 0.24),
    (EmailEnrollmentStatus.REPLIED, 0.12),
    (EmailEnrollmentStatus.BOUNCED, 0.08),
    (EmailEnrollmentStatus.UNSUBSCRIBED, 0.08),
    (EmailEnrollmentStatus.PAUSED, 0.04),
    (EmailEnrollmentStatus.FAILED, 0.04),
)

# Share of enrolled people who register *after* being messaged. Drives the
# "Registered after messaging" tile and its conversion percentage.
REGISTERED_AFTER_SHARE = 0.32

# Share who actually turned up. Drives the "Attended" tile, and the fact that
# any check-in exists at all is what makes that tile show rather than hide.
ATTENDED_SHARE = 0.56

# Share whose reminder was dropped because its moment had already gone — the
# late registrant case. Their enrolment completes with no pre_event_reminder
# log row, which is exactly how the real skip looks in the database.
REMINDER_MISSED_SHARE = 0.16

WA_STEPS = (
    (1, TemplateType.REGISTRATION_CONFIRMATION),
    (2, TemplateType.PRE_EVENT_REMINDER),
    (3, TemplateType.POST_EVENT_THANK_YOU),
)


def _allocate(count: int, mix) -> list:
    """Expand a (key, share) mix into exactly `count` keys."""
    out = []
    for key, share in mix[:-1]:
        out.extend([key] * int(round(count * share)))
    out.extend([mix[-1][0]] * max(0, count - len(out)))
    return out[:count]


class Command(BaseCommand):
    help = (
        'LOCAL ONLY: seed WhatsApp + Email campaign demo data so the analytics '
        'screens show realistic numbers.'
    )

    def add_arguments(self, parser):
        parser.add_argument('--email', default='demo@example.com',
                            help='Account that owns the seeded workspace.')
        parser.add_argument('--into-existing-workspace', action='store_true',
                            help="Seed into this user's newest active workspace.")
        parser.add_argument('--workspace-id', default=None,
                            help=(
                                'Seed into this exact workspace. Beats --into-'
                                'existing-workspace, which only guesses at the '
                                'newest membership — seeding the wrong workspace '
                                'is why a screen still looks empty afterwards.'
                            ))
        parser.add_argument('--workspace-slug', default='dev-seed-workspace')
        parser.add_argument('--count', type=int, default=50,
                            help='Enrolments per channel (default 50).')
        parser.add_argument('--wipe', action='store_true',
                            help='Remove previously seeded demo rows first.')
        parser.add_argument('--activate', action='store_true',
                            help=(
                                'Create the WhatsApp campaign as active. Off by '
                                'default: an active campaign with due enrolments '
                                'hands every row to your local worker to send.'
                            ))

    def handle(self, *args, **options):
        if not settings.DEBUG:
            raise CommandError(
                'Refusing to run with DEBUG=False. This command writes demo '
                'rows and is for local databases only.'
            )

        email = options['email'].strip().lower()
        count = max(1, options['count'])

        user = User.objects.filter(email=email).first()
        if not user:
            raise CommandError(
                f'No user {email}. Run seed_dev_data first, or pass --email '
                'with the address you log in with.'
            )

        workspace = self._resolve_workspace(user, options)
        self.stdout.write(f'Workspace: {workspace.name} (id={workspace.id})')

        if options['wipe']:
            self._wipe(workspace)

        with transaction.atomic():
            event = self._event(workspace, user)
            form = self._form(workspace, user, event)
            leads = self._leads(workspace, event, user, count)
            wa = self._seed_whatsapp(workspace, user, event, form, leads,
                                     activate=options['activate'])
            em = self._seed_email(workspace, user, leads)

        self.stdout.write(self.style.SUCCESS(
            f'\nDone.\n'
            f'  Event:    {event.name}\n'
            f'  WhatsApp: {WA_CAMPAIGN_NAME} — {wa["enrolled"]} enrolled, '
            f'{wa["registered"]} registered after messaging, '
            f'{wa["logs"]} message logs, {wa["invites"]} invitations, '
            f'{wa["checkins"]} check-ins\n'
            f'  Email:    {EMAIL_SEQUENCE_NAME} — {em["enrolled"]} enrolled, '
            f'{em["logs"]} send logs\n'
            f'  Campaign status: '
            f'{"active" if options["activate"] else "paused (nothing will send)"}\n'
        ))

    # ------------------------------------------------------------------ setup

    def _resolve_workspace(self, user, options) -> Workspace:
        if options['workspace_id']:
            workspace = Workspace.objects.filter(id=options['workspace_id']).first()
            if not workspace:
                raise CommandError(f'No workspace {options["workspace_id"]}.')
            if not WorkspaceMembership.objects.filter(
                workspace=workspace, user=user, is_active=True,
            ).exists():
                # The app scopes every list to your membership, so seeding a
                # workspace you cannot open produces rows you will never see.
                raise CommandError(
                    f'{user.email} is not an active member of {workspace.name}. '
                    'Seeded rows would be invisible in the UI.'
                )
            return workspace

        if options['into_existing_workspace']:
            membership = (
                WorkspaceMembership.objects
                .filter(user=user, is_active=True)
                .select_related('workspace')
                .order_by('-created_at')
                .first()
            )
            if membership:
                return membership.workspace
            self.stdout.write(self.style.WARNING(
                'No active membership found; falling back to the demo workspace.'
            ))

        workspace, _ = Workspace.objects.get_or_create(
            slug=options['workspace_slug'],
            defaults={
                'name': 'Dev Seed Workspace',
                'owner': user,
                'domain': 'dev-seed.example.com',
                'currency': 'USD',
            },
        )
        WorkspaceMembership.objects.update_or_create(
            workspace=workspace, user=user,
            defaults={'role': 'admin', 'is_active': True},
        )
        return workspace

    def _event(self, workspace, user) -> Event:
        start = timezone.localdate() + timedelta(days=21)
        event, _ = Event.objects.update_or_create(
            workspace=workspace,
            name=EVENT_NAME,
            defaults={
                'owner': user,
                'description': 'Demo event backing the campaign analytics seed.',
                'start_date': start,
                'end_date': start,
                'start_time': time(10, 0),
                'end_time': time(17, 0),
                'timezone': 'Asia/Kolkata',
                'venue_name': 'Demo Convention Centre',
                'city': 'Chennai',
                'country': 'India',
                'status': Event.EventStatus.ACTIVE,
                # Left off deliberately. The standalone reminder/thank-you sweeps
                # pick up qualified leads on any event that has these enabled —
                # 50 demo leads would be 50 real send attempts.
                'whatsapp_reminder_enabled': False,
                'whatsapp_thankyou_enabled': False,
            },
        )
        return event

    def _form(self, workspace, user, event) -> Form:
        form, _ = Form.objects.update_or_create(
            workspace=workspace,
            name=FORM_NAME,
            defaults={
                'description': 'Demo registration form.',
                'status': 'published',
                'fields': [
                    {'id': 'f1', 'type': 'text', 'label': 'Full Name', 'required': True},
                    {'id': 'f2', 'type': 'email', 'label': 'Email', 'required': True},
                    {'id': 'f3', 'type': 'whatsapp', 'label': 'WhatsApp Number', 'required': True},
                ],
                'lead_mapping': {'f1': 'first_name', 'f2': 'email', 'f3': 'whatsapp_phone'},
                # A submission only enrols into a campaign when it carries the
                # campaign's event, and this is one of the two ways it can.
                'settings': {'default_event_id': str(event.id)},
                'created_by': user,
            },
        )
        return form

    def _leads(self, workspace, event, user, count) -> list:
        leads = []
        for i in range(1, count + 1):
            email = f'demo.lead{i:03d}@{LEAD_DOMAIN}'
            # Deterministic, obviously fake, and valid enough for
            # format_phone_for_whatsapp to normalise consistently.
            phone = f'+9199000{i:05d}'

            person, _ = Person.objects.update_or_create(
                primary_email=email,
                defaults={
                    'full_name': f'Demo Lead {i:03d}',
                    'primary_phone': phone,
                    'current_company': f'Demo Co {i % 12 + 1}',
                    'current_title': 'Head of Demos',
                    'first_seen_event': event,
                    'last_seen_event': event,
                },
            )
            lead, _ = Lead.objects.update_or_create(
                person=person, event=event, source='form',
                defaults={
                    'workspace': workspace,
                    'workspace_assignment_source': 'explicit',
                    'first_name': 'Demo',
                    'last_name': f'Lead {i:03d}',
                    'display_name': f'Demo Lead {i:03d}',
                    'company': f'Demo Co {i % 12 + 1}',
                    'job_title': 'Head of Demos',
                    'email': email,
                    'phone': phone,
                    # whatsapp_number reads ONLY this field — a lead with just
                    # `phone` set is invisible to every WhatsApp campaign.
                    'whatsapp_phone': phone,
                    'whatsapp_opt_out': False,
                    'event_name': event.name,
                    'event_date': event.start_date,
                    'captured_by': user,
                    'status': 'qualified',
                    'lead_score': 40 + (i % 50),
                },
            )
            leads.append(lead)
        return leads

    # --------------------------------------------------------------- whatsapp

    def _seed_whatsapp(self, workspace, user, event, form, leads, *, activate):
        campaign, _ = WhatsAppCampaign.objects.update_or_create(
            workspace=workspace,
            name=WA_CAMPAIGN_NAME,
            defaults={
                'event': event,
                'description': 'Demo campaign for the analytics screen.',
                # Paused unless asked otherwise. process_whatsapp_campaign_enrollments
                # requires campaign__status='active', so this is the switch that
                # keeps 50 seeded rows away from a live sender.
                'status': (CampaignStatus.ACTIVE if activate
                           else CampaignStatus.PAUSED),
                'trigger_type': CampaignTriggerType.FORM_SUBMITTED,
                'timezone': 'Asia/Kolkata',
                'send_window_start': time(9, 0),
                'send_window_end': time(17, 0),
                'send_weekdays': [0, 1, 2, 3, 4],
                'created_by': user,
            },
        )

        for order, template in WA_STEPS:
            WhatsAppCampaignStep.objects.update_or_create(
                campaign=campaign, step_order=order,
                defaults={
                    'template_type': template,
                    'delay_days': 1 if template == TemplateType.PRE_EVENT_REMINDER else 0,
                    'delay_hours': 2 if template == TemplateType.POST_EVENT_THANK_YOU else 0,
                    'delay_minutes': 0,
                    'delay_anchor': WhatsAppCampaignStep.anchor_for(template),
                    'is_enabled': True,
                },
            )

        now = timezone.now()
        statuses = _allocate(len(leads), WA_ENROLLMENT_MIX)
        rsvp_statuses = _allocate(len(leads), RSVP_MIX)
        registered_cutoff = int(round(len(leads) * REGISTERED_AFTER_SHARE))
        attended_cutoff = int(round(len(leads) * ATTENDED_SHARE))
        # Taken from the end of the list so it does not overlap the people who
        # registered late, which would conflate two separate stories.
        missed_from = len(leads) - int(round(len(leads) * REMINDER_MISSED_SHARE))

        enrollments, backdated, logs, invites, submissions = [], [], [], [], []
        checkins = []

        for i, (lead, status) in enumerate(zip(leads, statuses)):
            with_failure = status == 'completed_with_failures'
            real_status = EnrollmentStatus.COMPLETED if with_failure else status
            # Spread enrolments over the last few weeks so the list does not all
            # share one timestamp.
            enrolled_at = now - timedelta(days=12 + (i % 9), hours=i % 24)

            enrollment, _ = WhatsAppCampaignEnrollment.objects.update_or_create(
                campaign=campaign, lead=lead,
                defaults={
                    'status': real_status,
                    'current_step_order': 3 if real_status == EnrollmentStatus.COMPLETED else (i % 3) + 1,
                    'failed_send_count': 1 if with_failure else 0,
                    'last_sent_at': enrolled_at + timedelta(days=1),
                    # Future, always. An active enrolment already due is exactly
                    # what the processor picks up.
                    'next_send_at': (now + timedelta(days=2)
                                     if real_status == EnrollmentStatus.ACTIVE else None),
                },
            )
            enrollment.enrolled_at = enrolled_at
            backdated.append(enrollment)
            enrollments.append(enrollment)

            # --- message logs: one per step, per the unique constraint on
            # (campaign, recipient_phone, template_name).
            wire_phone = format_phone_for_whatsapp(lead.whatsapp_number) or lead.whatsapp_number
            reached = 1 if real_status in (
                EnrollmentStatus.ACTIVE, EnrollmentStatus.WAITING_FOR_CONDITION,
            ) else 3

            # The late-registrant slice: their enrolment ran to the end, but the
            # reminder's moment had gone by the time the sequence reached it, so
            # no log row for it was ever written. That absence is what
            # _missed_reminders reads.
            skips_reminder = i >= missed_from and reached == 3

            for order, template in WA_STEPS[:reached]:
                if skips_reminder and template == TemplateType.PRE_EVENT_REMINDER:
                    WhatsAppMessageLog.objects.filter(
                        campaign=campaign,
                        recipient_phone=wire_phone,
                        template_name=template,
                    ).delete()
                    continue

                if with_failure and order == 2:
                    log_status = WhatsAppMessageLog.MessageStatus.FAILED
                    error = 'Demo: recipient unreachable (131026)'
                elif (i + order) % 5 == 0:
                    log_status = WhatsAppMessageLog.MessageStatus.SENT
                    error = None
                elif (i + order) % 3 == 0:
                    log_status = WhatsAppMessageLog.MessageStatus.DELIVERED
                    error = None
                else:
                    log_status = WhatsAppMessageLog.MessageStatus.READ
                    error = None

                log, _ = WhatsAppMessageLog.objects.update_or_create(
                    campaign=campaign,
                    recipient_phone=wire_phone,
                    template_name=template,
                    defaults={
                        'event': event,
                        'status': log_status,
                        'error_message': error,
                        'message_id': f'wamid.demo.{i:03d}.{order}',
                    },
                )
                logs.append(log)

            # --- RSVP invitation, matched later by normalised phone
            invite, _ = EventInvitation.objects.update_or_create(
                event=event, phone=wire_phone,
                defaults={
                    'name': lead.display_name,
                    'email': lead.email or '',
                    'channel': 'whatsapp',
                    'status': rsvp_statuses[i],
                },
            )
            invites.append(invite)

            # --- registration AFTER enrolment. Submissions dated before the
            # enrolment are excluded by registration_outcome on purpose, so the
            # ordering here is what makes the tile non-zero.
            if i < registered_cutoff:
                submission, created = FormSubmission.objects.get_or_create(
                    form=form, event=event, lead=lead,
                    defaults={
                        'data': {
                            'f1': lead.display_name,
                            'f2': lead.email,
                            'f3': lead.whatsapp_phone,
                        },
                        'converted_to_lead': True,
                        'registration_status': 'confirmed',
                    },
                )
                submission.submitted_at = enrolled_at + timedelta(days=1, hours=6)
                submissions.append(submission)

            # --- attendance. Written the way a real check-in is: the QR scan
            # sets the flat flag and logs the activity together (apps/qr/views),
            # and only the activity carries the event id, which is what the
            # outcome counts on.
            if i < attended_cutoff:
                custom = dict(lead.custom_fields_data or {})
                custom['checked_in'] = True
                lead.custom_fields_data = custom
                lead.save(update_fields=['custom_fields_data'])

                activity, created = LeadActivity.objects.get_or_create(
                    lead=lead,
                    action='event_checkin',
                    changes__event_id=str(event.id),
                    defaults={
                        'details': f'Checked in at {event.name}',
                        'changes': {
                            'event_id': str(event.id),
                            'event_name': event.name,
                            'event_date': event.start_date.isoformat(),
                        },
                    },
                )
                checkins.append(activity)

        # enrolled_at / submitted_at are auto_now_add: ignored on create, but
        # honoured by bulk_update, which issues a plain UPDATE.
        WhatsAppCampaignEnrollment.objects.bulk_update(backdated, ['enrolled_at'])
        if submissions:
            FormSubmission.objects.bulk_update(submissions, ['submitted_at'])

        return {
            'enrolled': len(enrollments),
            'logs': len(logs),
            'invites': len(invites),
            'registered': len(submissions),
            'checkins': len(checkins),
        }

    # ------------------------------------------------------------------ email

    def _seed_email(self, workspace, user, leads):
        sequence, _ = EmailSequence.objects.update_or_create(
            workspace=workspace,
            name=EMAIL_SEQUENCE_NAME,
            defaults={
                'description': 'Demo sequence for the analytics screen.',
                # Paused for the same reason as the WhatsApp campaign.
                'status': SequenceStatus.PAUSED,
                'trigger_type': SequenceTriggerType.LEAD_CREATED,
                'timezone': 'Asia/Kolkata',
                'send_window_start': time(9, 0),
                'send_window_end': time(17, 0),
                'send_weekdays': [0, 1, 2, 3, 4],
                'created_by': user,
            },
        )

        steps = []
        for order, subject in (
            (1, 'Thanks for registering'),
            (2, 'What to expect on the day'),
            (3, 'See you tomorrow'),
        ):
            step, _ = SequenceStep.objects.update_or_create(
                sequence=sequence, step_order=order,
                defaults={
                    'subject': f'{subject} — {EVENT_NAME}',
                    'body_html': f'<p>{subject}.</p>',
                    'delay_days': order - 1,
                    'delay_hours': 0,
                    'is_enabled': True,
                },
            )
            steps.append(step)

        now = timezone.now()
        statuses = _allocate(len(leads), EMAIL_ENROLLMENT_MIX)
        enrollments, backdated, logs = [], [], []

        for i, (lead, status) in enumerate(zip(leads, statuses)):
            enrolled_at = now - timedelta(days=12 + (i % 9), hours=i % 24)
            enrollment, _ = SequenceEnrollment.objects.update_or_create(
                sequence=sequence, lead=lead,
                defaults={
                    'status': status,
                    'current_step_order': (3 if status == EmailEnrollmentStatus.COMPLETED
                                           else (i % 3) + 1),
                    'next_send_at': (now + timedelta(days=2)
                                     if status == EmailEnrollmentStatus.ACTIVE else None),
                },
            )
            enrollment.enrolled_at = enrolled_at
            backdated.append(enrollment)
            enrollments.append(enrollment)

            reached = 1 if status == EmailEnrollmentStatus.ACTIVE else len(steps)
            for step in steps[:reached]:
                failed = status == EmailEnrollmentStatus.FAILED and step.step_order == 1
                bounced = status == EmailEnrollmentStatus.BOUNCED and step.step_order == 1
                sent_at = enrolled_at + timedelta(days=step.step_order - 1, hours=3)

                # A plausible taper: most sends are opened, fewer clicked, fewer
                # still replied. Flat rates make the funnel chart meaningless.
                opened = (not failed and not bounced and (i + step.step_order) % 10 < 6)
                clicked = opened and (i + step.step_order) % 10 < 3
                replied = (status == EmailEnrollmentStatus.REPLIED
                           and step.step_order == reached)

                log, _ = EmailSendLog.objects.update_or_create(
                    sequence_enrollment=enrollment,
                    sequence_step=step,
                    defaults={
                        'workspace': workspace,
                        'lead': lead,
                        'recipient_email': lead.email,
                        'source': SendLogSource.SEQUENCE,
                        'status': (SendLogStatus.FAILED if failed
                                   else SendLogStatus.SENT),
                        'error_message': 'Demo: mailbox rejected the message' if failed else '',
                        'sent_at': None if failed else sent_at,
                        'opened_at': sent_at + timedelta(hours=2) if opened else None,
                        'clicked_at': sent_at + timedelta(hours=3) if clicked else None,
                        'replied_at': sent_at + timedelta(hours=8) if replied else None,
                        'bounced_at': sent_at + timedelta(minutes=5) if bounced else None,
                        'bounce_type': 'hard' if bounced else '',
                        'provider_message_id': f'demo-msg-{i:03d}-{step.step_order}',
                    },
                )
                logs.append(log)

        SequenceEnrollment.objects.bulk_update(backdated, ['enrolled_at'])

        return {'enrolled': len(enrollments), 'logs': len(logs)}

    # ------------------------------------------------------------------- wipe

    def _wipe(self, workspace):
        # Every filter is scoped to this workspace. Matching on name or on the
        # demo.test domain alone would reach across workspaces, so seeding two
        # of them and wiping one would silently empty the other.
        leads = Lead.objects.filter(workspace=workspace, email__endswith=f'@{LEAD_DOMAIN}')
        lead_ids = list(leads.values_list('id', flat=True))
        events = Event.objects.filter(workspace=workspace, name=EVENT_NAME)

        WhatsAppMessageLog.objects.filter(
            campaign__workspace=workspace, campaign__name=WA_CAMPAIGN_NAME,
        ).delete()
        WhatsAppCampaign.objects.filter(workspace=workspace, name=WA_CAMPAIGN_NAME).delete()
        EmailSendLog.objects.filter(
            sequence_enrollment__sequence__workspace=workspace,
            sequence_enrollment__sequence__name=EMAIL_SEQUENCE_NAME,
        ).delete()
        EmailSequence.objects.filter(workspace=workspace, name=EMAIL_SEQUENCE_NAME).delete()
        FormSubmission.objects.filter(lead_id__in=lead_ids).delete()
        EventInvitation.objects.filter(event__in=events).delete()
        Form.objects.filter(workspace=workspace, name=FORM_NAME).delete()

        # Persons are workspace-less, so only drop the ones whose every lead
        # belonged to the rows just removed.
        person_ids = list(leads.values_list('person_id', flat=True))
        leads.delete()
        Person.objects.filter(
            id__in=person_ids, primary_email__endswith=f'@{LEAD_DOMAIN}',
        ).exclude(leads__isnull=False).delete()
        events.delete()

        self.stdout.write(self.style.WARNING(f'Wiped previous {TAG} rows.'))
