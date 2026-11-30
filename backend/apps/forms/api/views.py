import logging

from django.db.models import F
from django.shortcuts import get_object_or_404
from django.utils.decorators import method_decorator
from rest_framework import generics, permissions, status
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from rest_framework.views import APIView

from common.decorators import safe_ratelimit
from common.mixins import EventContentPermissionMixin, WorkspaceModulePermissionMixin
from apps.workspaces.models import Workspace
from apps.workspaces.services.tenant_public import assert_public_resource_tenant
from ..models import Form, FormSubmission
from .serializers import (
    FormSerializer,
    PublicFormSerializer,
    FormSubmissionSerializer,
    FormSubmissionCreateSerializer,
    FormSubmissionSpamUpdateSerializer,
    FormGenerateFromPromptSerializer,
    FormRefineFromPromptSerializer,
    FormCreateFromTemplateSerializer,
)

logger = logging.getLogger(__name__)

class FormSubmissionPagination(PageNumberPagination):
    """Match UI table page size; honour ?page_size= for CSV export bulk fetches."""

    page_size = 10
    page_size_query_param = "page_size"
    max_page_size = 100


# ── Authenticated views ──────────────────────────────────────────────────────

class FormListCreateView(EventContentPermissionMixin, generics.ListCreateAPIView):
    serializer_class = FormSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        return Form.objects.filter(workspace_id=self.kwargs['workspace_id'])

    def perform_create(self, serializer):
        workspace = get_object_or_404(Workspace, id=self.kwargs['workspace_id'])
        serializer.save(workspace=workspace, created_by=self.request.user)


class FormDetailView(EventContentPermissionMixin, generics.RetrieveUpdateDestroyAPIView):
    serializer_class = FormSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        return Form.objects.filter(workspace_id=self.kwargs['workspace_id'])

    def get_object(self):
        return get_object_or_404(
            Form,
            id=self.kwargs['pk'],
            workspace_id=self.kwargs['workspace_id'],
        )


class FormPublishView(EventContentPermissionMixin, APIView):

    def get_required_permission_action(self):
        return 'edit'
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, workspace_id, pk):
        form = get_object_or_404(Form, id=pk, workspace_id=workspace_id)
        form.status = 'published'
        form.save(update_fields=['status', 'updated_at'])
        return Response(FormSerializer(form).data)


class FormUnpublishView(EventContentPermissionMixin, APIView):

    def get_required_permission_action(self):
        return 'edit'
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, workspace_id, pk):
        form = get_object_or_404(Form, id=pk, workspace_id=workspace_id)
        form.status = 'draft'
        form.save(update_fields=['status', 'updated_at'])
        return Response(FormSerializer(form).data)


class FormAiStatusView(EventContentPermissionMixin, APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, workspace_id):
        from ..services.form_generator import is_ai_available

        return Response({"available": is_ai_available()})


class FormTemplateListView(EventContentPermissionMixin, APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, workspace_id):
        from ..services.form_templates import list_form_templates

        return Response({"templates": list_form_templates()})


class FormCreateFromTemplateView(EventContentPermissionMixin, APIView):

    def get_required_permission_action(self):
        return 'create'
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, workspace_id):
        from apps.events.models.event import Event
        from ..services.form_templates import create_form_from_template, get_form_template

        serializer = FormCreateFromTemplateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        template_key = serializer.validated_data["template_key"]
        if not get_form_template(template_key):
            return Response(
                {"detail": f"Unknown template: {template_key}"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        workspace = get_object_or_404(Workspace, id=workspace_id)
        event = None
        event_id = serializer.validated_data.get("event_id")
        if event_id:
            event = Event.objects.filter(
                id=event_id,
                workspace_id=workspace_id,
            ).first()
            if not event:
                return Response(
                    {"detail": "Event not found in this workspace."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        try:
            form = create_form_from_template(
                workspace,
                template_key,
                event=event,
                created_by=request.user,
                name=(serializer.validated_data.get("name") or "").strip() or None,
                publish=serializer.validated_data.get("publish", True),
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        return Response(FormSerializer(form).data, status=status.HTTP_201_CREATED)


@method_decorator(safe_ratelimit(key="user", rate="10/h", method="POST"), name="dispatch")
class FormGenerateFromPromptView(EventContentPermissionMixin, APIView):

    def get_required_permission_action(self):
        return 'edit'
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, workspace_id):
        from ..services.form_generator import generate_form_from_prompt, is_ai_available

        if not is_ai_available():
            return Response(
                {"detail": "AI form generation is not configured."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        serializer = FormGenerateFromPromptSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        workspace = get_object_or_404(Workspace, id=workspace_id)

        try:
            form = generate_form_from_prompt(
                workspace=workspace,
                prompt=serializer.validated_data["prompt"],
                module=serializer.validated_data["module"],
                created_by=request.user,
            )
        except RuntimeError as exc:
            return Response(
                {"detail": str(exc)},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        except Exception:
            logger.exception("Form AI generation failed for workspace %s", workspace_id)
            return Response(
                {"detail": "Could not generate form. Please try again."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        return Response(FormSerializer(form).data, status=status.HTTP_201_CREATED)


@method_decorator(safe_ratelimit(key="user", rate="30/h", method="POST"), name="dispatch")
class FormRefineFromPromptView(EventContentPermissionMixin, APIView):

    def get_required_permission_action(self):
        return 'edit'
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, workspace_id, pk):
        from ..services.form_generator import is_ai_available, refine_form_from_prompt
        from ..services.form_ai_chat import append_chat_message

        if not is_ai_available():
            return Response(
                {"detail": "AI form editing is not configured."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        form = get_object_or_404(Form, id=pk, workspace_id=workspace_id)
        serializer = FormRefineFromPromptSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        prompt = serializer.validated_data["prompt"]

        append_chat_message(form, "user", prompt)
        form.refresh_from_db()

        try:
            updated = refine_form_from_prompt(form=form, prompt=prompt)
            assistant_text = "Done — I updated the form. Review the canvas and save when ready."
            messages = append_chat_message(updated, "assistant", assistant_text)
        except ValueError as exc:
            messages = append_chat_message(form, "assistant", str(exc))
            return Response(
                {"detail": str(exc), "messages": messages},
                status=status.HTTP_400_BAD_REQUEST,
            )
        except RuntimeError as exc:
            messages = append_chat_message(form, "assistant", str(exc))
            return Response(
                {"detail": str(exc), "messages": messages},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        except Exception:
            logger.exception("Form AI refine failed for form %s", pk)
            err = "Could not apply AI changes. Please try again."
            messages = append_chat_message(form, "assistant", err)
            return Response(
                {"detail": err, "messages": messages},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        return Response(
            {
                "form": FormSerializer(updated).data,
                "messages": messages,
            }
        )


class FormAiChatView(EventContentPermissionMixin, APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, workspace_id, pk):
        from ..services.form_ai_chat import get_chat_history

        form = get_object_or_404(Form, id=pk, workspace_id=workspace_id)
        messages = get_chat_history(form, seed_welcome=True)
        return Response({"messages": messages})


class FormDuplicateView(EventContentPermissionMixin, APIView):

    def get_required_permission_action(self):
        return 'create'
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, workspace_id, pk):
        form = get_object_or_404(Form, id=pk, workspace_id=workspace_id)
        from ..services.duplicate_form import duplicate_form

        duplicate = duplicate_form(form, created_by=request.user)
        return Response(FormSerializer(duplicate).data, status=status.HTTP_201_CREATED)


class FormSubmissionsListView(EventContentPermissionMixin, generics.ListAPIView):
    serializer_class = FormSubmissionSerializer
    permission_classes = [permissions.IsAuthenticated]
    pagination_class = FormSubmissionPagination

    def get_queryset(self):
        form = get_object_or_404(
            Form, id=self.kwargs['pk'], workspace_id=self.kwargs['workspace_id']
        )
        qs = form.submissions.select_related('lead', 'event').order_by('-submitted_at')
        folder = self.request.query_params.get('folder', 'inbox')
        if folder == 'spam':
            qs = qs.filter(is_spam=True)
        # inbox — exclude spam unless folder=all requested
        elif folder == 'all':
            pass
        else:
            qs = qs.filter(is_spam=False)

        search = (self.request.query_params.get('search') or '').strip()
        if search:
            like = f'%{search}%'
            qs = qs.extra(
                where=[
                    '(form_submissions.data::text ILIKE %s OR form_submissions.id::text ILIKE %s)',
                ],
                params=[like, like],
            )
        return qs


class FormSubmissionPartialUpdateView(EventContentPermissionMixin, generics.UpdateAPIView):
    """PATCH is_spam only (mark spam / restore to inbox)."""

    serializer_class = FormSubmissionSpamUpdateSerializer
    permission_classes = [permissions.IsAuthenticated]
    http_method_names = ['patch', 'options', 'head']
    lookup_url_kwarg = 'submission_id'

    def get_queryset(self):
        form = get_object_or_404(
            Form, id=self.kwargs['pk'], workspace_id=self.kwargs['workspace_id']
        )
        return FormSubmission.objects.filter(form=form)

    def perform_update(self, serializer):
        serializer.save()


class FormAnalyticsView(EventContentPermissionMixin, APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, workspace_id, pk):
        form = get_object_or_404(Form, id=pk, workspace_id=workspace_id)
        from ..services.form_analytics import build_form_analytics_payload

        return Response(build_form_analytics_payload(form))


class FormPreviewView(EventContentPermissionMixin, APIView):
    """Authenticated preview for draft or published forms (same payload as public render)."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, workspace_id, pk):
        form = get_object_or_404(Form, id=pk, workspace_id=workspace_id)
        return Response(PublicFormSerializer(form).data)


class FormSubmissionConvertToLeadView(WorkspaceModulePermissionMixin, APIView):
    permission_module = 'lead'
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, workspace_id, pk, submission_id):
        form = get_object_or_404(Form, id=pk, workspace_id=workspace_id)
        submission = get_object_or_404(FormSubmission, id=submission_id, form=form)

        from ..services.submission_to_lead import submission_to_lead

        try:
            lead = submission_to_lead(
                form,
                submission,
                captured_by=request.user,
            )
        except ValueError:
            return Response(
                {'detail': 'Already converted to lead.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        from ..services.event_registration import confirm_and_finalize_event_registration

        _, pass_payload = confirm_and_finalize_event_registration(
            form,
            submission,
            workspace=form.workspace,
            captured_by=request.user,
        )

        response = {'detail': 'Lead created.', 'lead_id': str(lead.id)}
        if pass_payload:
            response['attendee_pass'] = pass_payload
        return Response(response)


# ── Public views (no auth) ───────────────────────────────────────────────────

def _owned_event_seat_confirmed(lead) -> bool:
    """False only when an owned-event attendee record holds them off a seat."""
    try:
        from apps.events.services.hosting import participant_for_lead

        participant = participant_for_lead(lead)
    except Exception:
        return True
    if participant is None:
        return True
    return participant.status in ('registered', 'checked_in')


def _request_consents(request) -> dict:
    consents = request.data.get('consents') if hasattr(request, 'data') else None
    return consents if isinstance(consents, dict) else {}


def _owned_event_attendee_payload(lead, consents=None) -> dict:
    """Attendee status and portal link for owned-event registrations."""
    try:
        from apps.events.services.hosting import (
            participant_for_lead,
            portal_url,
            record_consents,
        )

        participant = participant_for_lead(lead)
        if participant is None:
            return {}
        if consents:
            record_consents(participant, consents)
        return {
            'attendee_status': participant.status,
            'attendee_portal_url': portal_url(participant),
        }
    except Exception:
        return {}


class PublicFormDetailView(APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, request, form_id):
        form = get_object_or_404(Form, id=form_id, status='published')
        assert_public_resource_tenant(request, form.workspace)
        Form.objects.filter(id=form_id).update(view_count=F('view_count') + 1)
        return Response(PublicFormSerializer(form).data)


@method_decorator(safe_ratelimit(key='ip', rate='30/h', method='POST'), name='dispatch')
class PublicFormSubmitView(APIView):
    permission_classes = [permissions.AllowAny]

    def post(self, request, form_id):
        form = get_object_or_404(Form, id=form_id, status='published')
        assert_public_resource_tenant(request, form.workspace)
        serializer = FormSubmissionCreateSerializer(
            data=request.data, context={'form': form}
        )
        serializer.is_valid(raise_exception=True)

        from apps.events.models.event import Event

        event = None
        event_id = serializer.validated_data.get('event_id')
        if event_id:
            event = Event.objects.filter(
                id=event_id,
                workspace_id=form.workspace_id,
            ).first()
        else:
            default_event_id = (form.settings or {}).get('default_event_id')
            if default_event_id:
                event = Event.objects.filter(
                    id=default_event_id,
                    workspace_id=form.workspace_id,
                ).first()

        if event is not None:
            from apps.events.services.hosting import registration_gate_error

            gate_error = registration_gate_error(
                event,
                access_code=str(request.data.get('access_code') or ''),
                invite_token=str(serializer.validated_data.get('invite_token') or ''),
                consents=_request_consents(request),
            )
            if gate_error:
                return Response(
                    {'detail': gate_error, 'code': 'registration_refused'},
                    status=status.HTTP_403_FORBIDDEN,
                )

        attribution = dict(serializer.validated_data.get('attribution') or {})
        if not attribution.get('referrer'):
            header_ref = (request.META.get('HTTP_REFERER') or '').strip()
            if header_ref:
                from ..services.attribution import normalize_submission_attribution
                merged = normalize_submission_attribution(
                    {**attribution, 'referrer': header_ref},
                    is_embed=attribution.get('is_embed'),
                )
                attribution = merged

        from ..services.event_registration import (
            finalize_event_registration,
            initial_registration_status,
        )

        submission = FormSubmission.objects.create(
            form=form,
            event=event,
            data=serializer.validated_data['data'],
            attribution=attribution,
            registration_status=initial_registration_status(form),
        )

        from ..services.form_email_service import handle_form_submission_emails

        handle_form_submission_emails(form, submission)

        lead, pass_payload = finalize_event_registration(
            form,
            submission,
            workspace=form.workspace,
        )
        if lead:
            from apps.leads.services.ip_geo import apply_capture_ip_to_lead

            apply_capture_ip_to_lead(lead, request)

        invite_token = serializer.validated_data.get('invite_token')
        if invite_token:
            from apps.events.models.invitation import EventInvitation
            try:
                invite = EventInvitation.objects.get(token=invite_token)
                if invite.status != 'registered':
                    invite.status = 'registered'
                    invite.save(update_fields=['status'])
                    
                from apps.whatsapp.signals import rsvp_accepted
                rsvp_accepted.send(sender=EventInvitation, invite=invite)
            except EventInvitation.DoesNotExist:
                import logging
                logger = logging.getLogger(__name__)
                logger.warning(f"PublicFormSubmitView: invite_token {invite_token} not found.")

        from ..services.event_registration import should_issue_registration_pass

        if (
            lead
            and getattr(lead, 'whatsapp_number', None)
            # A submission that still needs an organiser's approval, or a
            # payment, is not a registration yet. The page says so and the pass
            # and email both wait on this same test — WhatsApp did not, so
            # somebody who had just read "the organizer will review your
            # request" got a message headed "Registration Confirmed" moments
            # later. Those two are enrolled when the registration becomes real,
            # from confirm_and_finalize_event_registration.
            and should_issue_registration_pass(form)
            # Owned events: a waitlisted registrant is not confirmed either.
            and _owned_event_seat_confirmed(lead)
        ):
            # We only fire this signal (which triggers WhatsApp campaign
            # enrollments) if the lead actually gave a number we can message.
            # Testing `phone` alone missed anyone who filled a WhatsApp field
            # and left the general phone blank — the signal never fired, so
            # they were never enrolled even though every send path would have
            # reached them on whatsapp_phone.
            from apps.whatsapp.signals import form_submitted as wa_form_submitted
            wa_form_submitted.send(sender=self.__class__, submission=submission, lead=lead)


        payload = {
            'id': str(submission.id),
            'submitted_at': submission.submitted_at,
            'registration_status': submission.registration_status,
            'success_message': form.settings.get(
                'success_message',
                'Thank you for your submission!',
            ),
            'converted_to_lead': submission.converted_to_lead,
        }
        if lead:
            payload['lead_id'] = str(lead.id)
            if pass_payload:
                payload['attendee_pass'] = pass_payload
            payload.update(_owned_event_attendee_payload(lead, _request_consents(request)))

        return Response(payload, status=status.HTTP_201_CREATED)


class FormEmailConfigView(EventContentPermissionMixin, APIView):

    def get_required_permission_action(self):
        return 'edit'
    """Report whether Resend is configured for form response emails."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, workspace_id):
        from ..services.form_email_service import get_resend_from_email, is_resend_configured

        configured = is_resend_configured()
        return Response(
            {
                "resend_configured": configured,
                "from_email": get_resend_from_email() if configured else "",
            }
        )
