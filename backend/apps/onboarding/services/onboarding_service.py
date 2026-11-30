# event-management/backend/apps/onboarding/services/onboarding_service.py
import secrets
import logging
from datetime import timedelta

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from apps.users.models import BusinessCard
from apps.onboarding.models import OnboardingSession
from apps.workspaces.models import WorkspaceMembership
from apps.events.tasks import ( refresh_workspace_discovered_events )

from apps.categories.models import Category
from apps.types.models import EventType

logger = logging.getLogger(__name__)

# Labels from frontend TeamMemberInvite → WorkspaceMembership.role
ONBOARDING_ROLE_TO_MEMBERSHIP = {
    "Event Manager": "event_manager",
    "Sales Representative": "sales_rep",
    "Marketing Manager": "viewer",
    "Account Executive": "sales_rep",
    "Business Development": "sales_rep",
    "Customer Success": "viewer",
    "Operations Manager": "event_manager",
    "Finance Manager": "finance",
    "Executive/C-Level": "admin",
    "Other": "viewer",
}


class OnboardingService:
    """Service for handling unified onboarding workflow."""

    @staticmethod
    def get_or_create_session(user):
        """
        Get or create onboarding session for user.
        """
        session, created = OnboardingSession.objects.get_or_create(
            user=user, defaults={"google_calendar_status": "not_connected"}
        )
        # Ensure google_calendar_status is set even if session already exists
        if not session.google_calendar_status:
            session.google_calendar_status = "not_connected"
            session.save(update_fields=["google_calendar_status"])
        return session

    @staticmethod
    @transaction.atomic
    def update_company_info(user, company_data):
        """
        Update company information.
        First step of onboarding.
        """
        session = OnboardingService.get_or_create_session(user)

        session.company_name = company_data.get("name")
        session.company_industry = company_data.get("industry", "")
        session.company_website = company_data.get("website", "")
        session.company_logo = company_data.get("logo", "")
        # session.company_description = company_data.get("company_size", company_data.get("description", ""))
        session.company_sizes = company_data.get("company_sizes", [])
        # session.target_region = company_data.get("target_region", "")
        session.company_created_at = timezone.now()

        # Update current step
        session.current_step = "company_created"
        session.save()

        return session

    @staticmethod
    @transaction.atomic
    def update_personal_profile(user, profile_data):
        """
        Update personal profile information.
        Second step of onboarding.
        """
        session = OnboardingService.get_or_create_session(user)

        session.full_name = profile_data.get("full_name")
        session.role = profile_data.get("role")
        session.job_title = profile_data.get("job_title")
        session.bio = profile_data.get("bio", "")
        session.photo = profile_data.get("photo", "")
        session.profile_completed_at = timezone.now()

        # Update current step
        session.current_step = "profile_completed"
        session.save()

        return session
    
    @staticmethod
    @transaction.atomic
    def update_icp(user, icp_data):

        session = OnboardingService.get_or_create_session(user)

        session.target_roles = icp_data.get("target_roles", [])
        session.target_company_sizes = icp_data.get("target_company_sizes", [])

        session.save()

        return session
    
    @staticmethod
    @transaction.atomic
    def update_goals(user, goals_data):

        session = OnboardingService.get_or_create_session(user)

        session.primary_goals = goals_data.get("primary_goals", [])
        session.average_deal_size = goals_data.get("average_deal_size", "")
        session.event_budget = goals_data.get("event_budget", "")
        session.target_region = goals_data.get("target_region", "")

        session.save()

        return session

    @staticmethod
    @transaction.atomic
    def connect_calendar(user, calendar_data):
        """
        Connect user's calendar (Google/Outlook).
        Third step of onboarding.
        """
        session = OnboardingService.get_or_create_session(user)

        session.calendar_provider = calendar_data.get("provider")
        session.calendar_access_token = calendar_data.get("access_token")
        session.calendar_refresh_token = calendar_data.get("refresh_token", "")
        session.calendar_token_expiry = calendar_data.get("token_expiry")
        session.calendar_id = calendar_data.get("calendar_id", "")
        session.calendar_email = calendar_data.get("calendar_email", "")
        session.calendar_is_connected = True
        session.calendar_connected_at = timezone.now()

        # Set google_calendar_status based on provider
        if calendar_data.get("provider") == "google":
            session.google_calendar_status = "connected"
        else:
            session.google_calendar_status = (
                session.google_calendar_status or "not_connected"
            )

        # Update current step
        session.current_step = "calendar_connected"
        session.save()

        return session

    @staticmethod
    @transaction.atomic
    def create_business_card(user, business_card_data):
        """
        Create or update business card for user.
        Third step of onboarding (between profile and calendar).

        Args:
            user: User creating business card
            business_card_data: Dict with business card fields
        """
        session = OnboardingService.get_or_create_session(user)

        # Create or update business card
        website = (business_card_data.get("website") or "").strip()
        if website and not website.startswith(("http://", "https://")):
            website = f"https://{website}"
        # Drop invalid website values rather than failing the whole save
        if website:
            from django.core.exceptions import ValidationError
            from django.core.validators import URLValidator

            try:
                URLValidator()(website)
            except ValidationError:
                website = ""

        # Prefer existing card for this user (default card may already exist).
        existing = (
            BusinessCard.objects.filter(user=user)
            .order_by("-created_at")
            .first()
        )
        defaults = {
            "full_name": business_card_data.get("full_name", ""),
            "designation": business_card_data.get("designation", ""),
            "company_name": business_card_data.get("company_name", ""),
            "phone_country_code": business_card_data.get(
                "phone_country_code", "+1"
            ),
            "phone_number": business_card_data.get("phone_number", ""),
            "work_email": business_card_data.get("work_email", ""),
            "social_links": business_card_data.get("social_links", []),
            "website": website or None,
            "location": business_card_data.get("location", "") or "",
            "bio": business_card_data.get("bio", "") or "",
        }
        layout_id = (business_card_data.get("layout_id") or "").strip()
        if layout_id:
            defaults["layout_id"] = layout_id
        colors = business_card_data.get("colors")
        if isinstance(colors, dict) and colors:
            defaults["colors"] = colors
        card_avatar = (business_card_data.get("card_avatar_url") or "").strip()
        if card_avatar:
            defaults["card_avatar_url"] = card_avatar
        company_logo = (business_card_data.get("company_logo") or "").strip()
        if company_logo:
            defaults["company_logo"] = company_logo
        banner = (business_card_data.get("banner_image_url") or "").strip()
        if banner:
            colors = dict(defaults.get("colors") or {})
            colors["_banner_url"] = banner
            defaults["colors"] = colors
        if existing:
            for key, value in defaults.items():
                setattr(existing, key, value)
            existing.save()
            business_card = existing
        else:
            business_card = BusinessCard.objects.create(user=user, **defaults)

        # Update current step
        session.current_step = "business_card_created"
        session.save()

        return business_card

    @staticmethod
    @transaction.atomic
    def send_team_invitations(user, invitations):
        """
        Send invitations to team members.
        Fourth step of onboarding.

        Args:
            user: User sending invitations
            invitations: List of dicts with 'email', 'name', 'role'
        """
        session = OnboardingService.get_or_create_session(user)

        # Process invitations
        invitation_list = []
        for invitation in invitations:
            token = secrets.token_urlsafe(32)
            expires_at = timezone.now() + timedelta(days=30)

            invitation_obj = {
                "email": invitation.get("email"),
                "name": invitation.get("name", ""),
                "role": invitation.get("role", ""),
                "token": token,
                "status": "pending",
                "expires_at": expires_at.isoformat(),
                "created_at": timezone.now().isoformat(),
            }
            invitation_list.append(invitation_obj)

        session.team_invitations = invitation_list
        session.team_invitations_sent_at = timezone.now()

        # Update current step
        session.current_step = "team_invited"
        session.save()

        return session

    @staticmethod
    def _map_onboarding_invite_role(label):
        if not label:
            return "viewer"
        return ONBOARDING_ROLE_TO_MEMBERSHIP.get(
            str(label).strip(),
            "viewer",
        )

    @staticmethod
    def build_company_size_range(selected_sizes):
        """
        Convert onboarding multi-select target company sizes
        into single ICP min/max range.
        """

        TARGET_COMPANY_SIZE_MAPPING = {
            "Startup 1-50": {"min": 1, "max": 50},
            "SMB 51-200": {"min": 51, "max": 200},
            "Mid-Market 201-1000": {"min": 201, "max": 1000},
            "Enterprise 1000+": {"min": 1001, "max": None},
            "Any": {},
        }

        mins = []
        maxs = []

        for label in selected_sizes or []:
            data = TARGET_COMPANY_SIZE_MAPPING.get(label)

            if not data:
                continue

            if data["min"] is not None:
                mins.append(data["min"])

            if data["max"] is not None:
                maxs.append(data["max"])

        result = {}

        if mins:
            result["min"] = min(mins)

        if maxs:
            result["max"] = max(maxs)

        return result

    @staticmethod
    @transaction.atomic
    def complete_onboarding(user, *, joined_workspace=None):
        """
        Mark onboarding as completed for user.

        When ``joined_workspace`` is set (invite / workspace join flows), onboarding
        is anchored to that workspace and we never provision a standalone company
        workspace from session company data—even if onboarding later adds company_name.

        Otherwise, creates a workspace if company_name was provided and the user
        has no active membership yet.
        """
        from apps.workspaces.models import Workspace
        from apps.workspaces.services.workspace_invite import (
            invite_email_to_workspace,
            invitation_email_succeeded,
        )

        session = OnboardingService.get_or_create_session(user)
        workspace = None

        if not session.company_name:
            from common.email_domain import suggest_company_name_from_email
            from apps.workspaces.services.workspace_provision import (
                resolve_company_name_for_user,
            )

            suggested = suggest_company_name_from_email(user.email)
            if suggested:
                session.company_name = suggested
                session.save(update_fields=["company_name", "updated_at"])
            else:
                resolved = resolve_company_name_for_user(user, session)
                if resolved:
                    session.company_name = resolved
                    session.save(update_fields=["company_name", "updated_at"])

        if joined_workspace is not None:
            workspace = joined_workspace

        existing_membership = WorkspaceMembership.objects.filter(
            user=user, is_active=True
        ).select_related("workspace").first()

        if workspace is None and existing_membership:
            workspace = existing_membership.workspace

        if workspace is None and session.company_name:
            from apps.workspaces.services.workspace_provision import (
                _workspace_metadata_from_session,
                provision_workspace_for_user,
                sync_icp_from_session,
            )

            workspace, _created = provision_workspace_for_user(
                user,
                session.company_name,
                session=session,
                assign_domain_claim=False,
            )
        elif workspace is not None and session:
            from apps.workspaces.services.workspace_provision import (
                _workspace_metadata_from_session,
                sync_icp_from_session,
            )

            sync_icp_from_session(workspace, session)
            ws_metadata = _workspace_metadata_from_session(session)
            if ws_metadata:
                merged = {**(workspace.metadata or {}), **ws_metadata}
                workspace.metadata = merged
                workspace.save(update_fields=["metadata", "updated_at"])

        if (
            workspace
            and session.team_invitations
            and getattr(settings, "RESEND_API_KEY", None)
        ):
            for inv in session.team_invitations:
                email = (inv.get("email") or "").strip()
                if not email:
                    continue
                role = OnboardingService._map_onboarding_invite_role(inv.get("role"))
                outcome = invite_email_to_workspace(workspace, user, email, role)
                if not outcome.get("ok"):
                    if outcome.get("code") == "already_member":
                        continue
                    logger.warning(
                        "Onboarding team invite skipped for %s: %s",
                        email,
                        outcome.get("error"),
                    )
                    continue
                if not invitation_email_succeeded(outcome.get("send_result")):
                    logger.warning(
                        "Onboarding team invite email failed for %s: %s",
                        email,
                        (outcome.get("send_result") or {}).get("error"),
                    )
        elif session.team_invitations and not getattr(settings, "RESEND_API_KEY", None):
            logger.info(
                "Skipping onboarding team invitation emails (RESEND_API_KEY not set)"
            )

        if workspace:
            BusinessCard.objects.filter(user=user, workspace__isnull=True).update(
                workspace=workspace
            )

        session.is_completed = True
        session.current_step = "completed"
        session.completed_at = timezone.now()
        session.save()

        if workspace and joined_workspace is None:
            from apps.workspaces.services.domain_claim import (
                assign_workspace_domain_claim,
            )

            assign_workspace_domain_claim(workspace, user)

        # if workspace:
        #     refresh_workspace_discovered_events.delay(
        #         str(workspace.id)
        #     )

        # Update user's signup completion flag
        user.is_signup_completed = True
        user.save()

        if joined_workspace is None:
            from apps.olai_lifecycle.models import ProductSignal
            from apps.olai_lifecycle.services.signals import record_signal

            # No-op for Events/team users.
            record_signal(user, ProductSignal.ONBOARDING_COMPLETED, source='web')

        return {
            "session": session,
            "workspace_id": (
                str(workspace.id)
                if workspace
                else None,
            ),
        }

    @staticmethod
    def get_onboarding_summary(user):
        """
        Get complete onboarding summary for user.
        Returns all onboarding data in one call.
        """
        session = OnboardingService.get_or_create_session(user)
        return session.get_summary()

    @staticmethod
    def accept_team_invitation(token, user):
        """
        Accept a team invitation using the invitation token.
        """
        try:
            # Find all sessions with this token in invitations
            sessions = OnboardingSession.objects.all()

            for session in sessions:
                for invitation in session.team_invitations:
                    if invitation.get("token") == token:
                        # Check if invitation is still valid
                        if invitation.get("status") != "pending":
                            raise ValueError(
                                f"Invitation already {invitation.get('status')}"
                            )

                        expires_at = timezone.datetime.fromisoformat(
                            invitation.get("expires_at")
                        )
                        if expires_at < timezone.now():
                            invitation["status"] = "expired"
                            session.save()
                            raise ValueError("Invitation has expired")

                        # Mark invitation as accepted
                        invitation["status"] = "accepted"
                        invitation["accepted_by"] = str(user.id)
                        invitation["accepted_at"] = timezone.now().isoformat()
                        session.save()

                        return {
                            "success": True,
                            "company": session.company_name,
                            "message": f"Accepted invitation to {session.company_name}",
                        }

            raise ValueError("Invalid invitation token")

        except Exception as e:
            raise ValueError(str(e))
