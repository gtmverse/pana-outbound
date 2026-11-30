"""Exhibitor portal API: sign-in, invitations, booth profile, team and leads.

Mounted under /api/public/exhibitor/. Booth endpoints use exhibitor sign-in
tokens (`Authorization: Exhibitor <token>`), never Pana user sessions.
"""

import csv

from django.db.models import Q
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.utils.decorators import method_decorator
from rest_framework import permissions, serializers, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.events.models.exhibitors import ExhibitorAccount, ExhibitorLead, ExhibitorMembership
from apps.events.services import exhibitors as svc
from common.decorators import safe_ratelimit

from .exhibitor_serializers import ExhibitorLeadSerializer, ExhibitorMembershipSerializer


def _error(exc: svc.ExhibitorError, http_status=status.HTTP_400_BAD_REQUEST):
    return Response({"detail": exc.message, "code": exc.code}, status=http_status)


class IsExhibitor(permissions.BasePermission):
    def has_permission(self, request, view):
        return isinstance(getattr(request, "user", None), ExhibitorAccount)


class _PublicView(APIView):
    permission_classes = [permissions.AllowAny]
    authentication_classes = []


class _ExhibitorView(APIView):
    authentication_classes = [svc.ExhibitorTokenAuthentication]
    permission_classes = [IsExhibitor]


def _account_payload(account: ExhibitorAccount) -> dict:
    memberships = (
        account.memberships.filter(status=ExhibitorMembership.Status.ACTIVE)
        .select_related("exhibitor", "exhibitor__event", "exhibitor__workspace")
        .order_by("-exhibitor__event__start_date", "exhibitor__company_name")
    )
    return {
        "account": {"id": str(account.id), "email": account.email, "name": account.name},
        "booths": [
            {
                "booth_code": m.exhibitor.booth_code,
                "company_name": m.exhibitor.company_name,
                "tier": m.exhibitor.tier,
                "booth_number": m.exhibitor.booth_number,
                "logo_url": m.exhibitor.logo_url,
                "role": m.role,
                "event": {
                    "name": m.exhibitor.event.name,
                    "start_date": m.exhibitor.event.start_date,
                    "end_date": m.exhibitor.event.end_date,
                    "venue_name": m.exhibitor.event.venue_name,
                    "city": m.exhibitor.event.city,
                },
                "organizer_name": getattr(m.exhibitor.workspace, "name", "") or "",
            }
            for m in memberships
        ],
    }


# ── Auth ────────────────────────────────────────────────────────────────────


class LoginSerializer(serializers.Serializer):
    email = serializers.EmailField()
    password = serializers.CharField(max_length=256, trim_whitespace=False)


class ExhibitorLoginView(_PublicView):
    @method_decorator(safe_ratelimit(key="ip", rate="20/15m", method="POST"))
    def post(self, request):
        data = LoginSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        try:
            account = svc.authenticate_account(data.validated_data["email"], data.validated_data["password"])
        except svc.ExhibitorError as exc:
            return _error(exc, status.HTTP_401_UNAUTHORIZED)
        return Response({"token": svc.issue_auth_token(account), **_account_payload(account)})


class ExhibitorLogoutView(_ExhibitorView):
    def post(self, request):
        header = (request.META.get("HTTP_AUTHORIZATION") or "").split()
        if len(header) == 2:
            svc.revoke_auth_token(header[1])
        return Response(status=status.HTTP_204_NO_CONTENT)


class ExhibitorMeView(_ExhibitorView):
    def get(self, request):
        return Response(_account_payload(request.user))


class ExhibitorForgotPasswordView(_PublicView):
    @method_decorator(safe_ratelimit(key="ip", rate="10/h", method="POST"))
    def post(self, request):
        email = str(request.data.get("email") or "")
        svc.request_password_reset(email)
        # Same answer whether or not the account exists.
        return Response({"detail": "If that email has an exhibitor account, a reset link is on its way."})


class ExhibitorResetPasswordView(_PublicView):
    @method_decorator(safe_ratelimit(key="ip", rate="20/h", method="POST"))
    def post(self, request):
        try:
            account = svc.reset_password(
                str(request.data.get("token") or ""),
                str(request.data.get("password") or ""),
            )
        except svc.ExhibitorError as exc:
            return _error(exc)
        return Response({"token": svc.issue_auth_token(account), **_account_payload(account)})


class ExhibitorInviteView(_PublicView):
    """GET invite details; POST to accept (set or confirm password)."""

    @method_decorator(safe_ratelimit(key="ip", rate="60/h", method="GET"))
    def get(self, request, token):
        try:
            membership = svc.membership_for_invite(token)
        except svc.ExhibitorError as exc:
            return _error(exc, status.HTTP_404_NOT_FOUND)
        exhibitor = membership.exhibitor
        return Response(
            {
                "email": membership.account.email,
                "name": membership.account.name,
                "has_account": membership.account.has_password,
                "role": membership.role,
                "company_name": exhibitor.company_name,
                "event_name": exhibitor.event.name,
                "organizer_name": getattr(exhibitor.workspace, "name", "") or "",
            }
        )

    @method_decorator(safe_ratelimit(key="ip", rate="20/h", method="POST"))
    def post(self, request, token):
        try:
            account = svc.accept_invite(
                token,
                name=str(request.data.get("name") or ""),
                password=str(request.data.get("password") or ""),
            )
        except svc.ExhibitorError as exc:
            return _error(exc)
        return Response({"token": svc.issue_auth_token(account), **_account_payload(account)})


# ── Booth ───────────────────────────────────────────────────────────────────


def _booth_payload(membership: ExhibitorMembership) -> dict:
    exhibitor = membership.exhibitor
    event = exhibitor.event
    return {
        "booth_code": exhibitor.booth_code,
        "company_name": exhibitor.company_name,
        "tier": exhibitor.tier,
        "booth_number": exhibitor.booth_number,
        "description": exhibitor.description,
        "logo_url": exhibitor.logo_url,
        "website": exhibitor.website,
        "contact_email": exhibitor.contact_email,
        "lead_capture_enabled": exhibitor.lead_capture_enabled,
        "role": membership.role,
        "event": {
            "name": event.name,
            "start_date": event.start_date,
            "end_date": event.end_date,
            "start_time": event.start_time,
            "venue_name": event.venue_name,
            "city": event.city,
        },
        "organizer_name": getattr(exhibitor.workspace, "name", "") or "",
        "stats": svc.booth_stats(exhibitor),
    }


class BoothProfileSerializer(serializers.Serializer):
    description = serializers.CharField(required=False, allow_blank=True)
    logo_url = serializers.URLField(required=False, allow_blank=True, max_length=1000)
    website = serializers.URLField(required=False, allow_blank=True, max_length=1000)
    contact_email = serializers.EmailField(required=False, allow_blank=True)


def _require_admin(membership: ExhibitorMembership):
    if membership.role != ExhibitorMembership.Role.ADMIN:
        return Response(
            {"detail": "Only booth admins can do this.", "code": "admin_only"},
            status=status.HTTP_403_FORBIDDEN,
        )
    return None


class BoothView(_ExhibitorView):
    def get(self, request, code):
        return Response(_booth_payload(svc.active_membership(request.user, code)))

    def patch(self, request, code):
        membership = svc.active_membership(request.user, code)
        denied = _require_admin(membership)
        if denied:
            return denied
        data = BoothProfileSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        exhibitor = membership.exhibitor
        for key, value in data.validated_data.items():
            setattr(exhibitor, key, value)
        exhibitor.save(update_fields=[*data.validated_data.keys(), "updated_at"])
        return Response(_booth_payload(membership))


class LeadCreateSerializer(serializers.Serializer):
    first_name = serializers.CharField(max_length=150)
    last_name = serializers.CharField(max_length=150, required=False, allow_blank=True, default="")
    email = serializers.EmailField(required=False, allow_blank=True, default="")
    phone = serializers.CharField(max_length=50, required=False, allow_blank=True, default="")
    company = serializers.CharField(max_length=150, required=False, allow_blank=True, default="")
    job_title = serializers.CharField(max_length=150, required=False, allow_blank=True, default="")
    rating = serializers.ChoiceField(choices=ExhibitorLead.Rating.choices, required=False, allow_blank=True, default="")
    notes = serializers.CharField(required=False, allow_blank=True, default="")


def _filtered_leads(exhibitor, params):
    qs = ExhibitorLead.objects.filter(exhibitor=exhibitor).select_related("captured_by")
    q = (params.get("q") or "").strip()
    if q:
        qs = qs.filter(
            Q(first_name__icontains=q)
            | Q(last_name__icontains=q)
            | Q(email__icontains=q)
            | Q(company__icontains=q)
        )
    for field in ("rating", "status"):
        value = (params.get(field) or "").strip()
        if value:
            qs = qs.filter(**{field: value})
    return qs


class BoothLeadsView(_ExhibitorView):
    def get(self, request, code):
        membership = svc.active_membership(request.user, code)
        rows = _filtered_leads(membership.exhibitor, request.query_params)
        return Response({"results": ExhibitorLeadSerializer(rows, many=True).data})

    def post(self, request, code):
        membership = svc.active_membership(request.user, code)
        exhibitor = membership.exhibitor
        if not exhibitor.lead_capture_enabled:
            return Response(
                {"detail": "Lead capture is turned off for this booth.", "code": "capture_disabled"},
                status=status.HTTP_409_CONFLICT,
            )
        data = LeadCreateSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        values = dict(data.validated_data)
        email = (values.get("email") or "").strip().lower()
        if email and ExhibitorLead.objects.filter(exhibitor=exhibitor, email__iexact=email).exists():
            return Response(
                {"detail": "You already have this lead.", "code": "duplicate_lead"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        values["email"] = email
        lead = ExhibitorLead.objects.create(
            exhibitor=exhibitor,
            event=exhibitor.event,
            captured_by=request.user,
            source=ExhibitorLead.Source.MANUAL,
            **values,
        )
        return Response(ExhibitorLeadSerializer(lead).data, status=status.HTTP_201_CREATED)


class BoothLeadScanView(_ExhibitorView):
    """POST {code} — an attendee ticket code, attendee link or event pass link."""

    def post(self, request, code):
        membership = svc.active_membership(request.user, code)
        try:
            lead, created = svc.capture_lead_from_code(
                membership.exhibitor,
                str(request.data.get("code") or ""),
                account=request.user,
            )
        except svc.ExhibitorError as exc:
            http = status.HTTP_404_NOT_FOUND if exc.code == "unknown_code" else status.HTTP_409_CONFLICT
            return _error(exc, http)
        return Response(
            {"created": created, "lead": ExhibitorLeadSerializer(lead).data},
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )


class LeadUpdateSerializer(serializers.Serializer):
    rating = serializers.ChoiceField(choices=ExhibitorLead.Rating.choices, required=False, allow_blank=True)
    status = serializers.ChoiceField(choices=ExhibitorLead.Status.choices, required=False)
    notes = serializers.CharField(required=False, allow_blank=True)


class BoothLeadDetailView(_ExhibitorView):
    def _lead(self, request, code, lead_id):
        membership = svc.active_membership(request.user, code)
        return get_object_or_404(ExhibitorLead, exhibitor=membership.exhibitor, id=lead_id)

    def patch(self, request, code, lead_id):
        lead = self._lead(request, code, lead_id)
        data = LeadUpdateSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        for key, value in data.validated_data.items():
            setattr(lead, key, value)
        lead.save(update_fields=[*data.validated_data.keys(), "updated_at"])
        return Response(ExhibitorLeadSerializer(lead).data)

    def delete(self, request, code, lead_id):
        self._lead(request, code, lead_id).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


def _csv_cell(value) -> str:
    text = "" if value is None else str(value)
    return f"'{text}" if text[:1] in ("=", "+", "-", "@") else text


class BoothLeadExportView(_ExhibitorView):
    def get(self, request, code):
        membership = svc.active_membership(request.user, code)
        rows = _filtered_leads(membership.exhibitor, request.query_params)
        response = HttpResponse(content_type="text/csv")
        response["Content-Disposition"] = f'attachment; filename="leads-{membership.exhibitor.booth_code}.csv"'
        writer = csv.writer(response)
        writer.writerow(
            ["First name", "Last name", "Email", "Phone", "Company", "Job title",
             "Rating", "Status", "Source", "Notes", "Captured by", "Captured at"]
        )
        for lead in rows:
            writer.writerow(
                [
                    _csv_cell(v)
                    for v in (
                        lead.first_name, lead.last_name, lead.email, lead.phone, lead.company,
                        lead.job_title, lead.get_rating_display() if lead.rating else "",
                        lead.get_status_display(), lead.get_source_display(), lead.notes,
                        (lead.captured_by.name or lead.captured_by.email) if lead.captured_by else "",
                        lead.created_at.isoformat(),
                    )
                ]
            )
        return response


class BoothTeamView(_ExhibitorView):
    def get(self, request, code):
        membership = svc.active_membership(request.user, code)
        rows = membership.exhibitor.memberships.select_related("account")
        return Response({"results": ExhibitorMembershipSerializer(rows, many=True).data})

    def post(self, request, code):
        membership = svc.active_membership(request.user, code)
        denied = _require_admin(membership)
        if denied:
            return denied
        from .exhibitor_serializers import InviteMemberSerializer

        data = InviteMemberSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        try:
            invited, link = svc.invite_member(membership.exhibitor, **data.validated_data)
        except svc.ExhibitorError as exc:
            return _error(exc)
        payload = ExhibitorMembershipSerializer(invited).data
        payload["invite_url"] = link
        return Response(payload, status=status.HTTP_201_CREATED)


class BoothTeamMemberView(_ExhibitorView):
    def delete(self, request, code, member_id):
        membership = svc.active_membership(request.user, code)
        denied = _require_admin(membership)
        if denied:
            return denied
        target = get_object_or_404(ExhibitorMembership, exhibitor=membership.exhibitor, id=member_id)
        if target.role == ExhibitorMembership.Role.ADMIN and target.status == ExhibitorMembership.Status.ACTIVE:
            admins = membership.exhibitor.memberships.filter(
                role=ExhibitorMembership.Role.ADMIN, status=ExhibitorMembership.Status.ACTIVE
            ).count()
            if admins <= 1:
                return Response(
                    {"detail": "A booth needs at least one admin.", "code": "last_admin"},
                    status=status.HTTP_400_BAD_REQUEST,
                )
        target.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
