from django.urls import path
from apps.billing.api import views as billing_views
from apps.workspaces.api import (
    access_requests,
    onboarding,
    invite,
    members,
    ownership,
    settings,
    workspace_deletion,
    icp_config,
    icp_profiles,
    icp_options,
    workspace_currencies,
    public_hosts,
)
from apps.workspaces.api.member_ui_preferences import (
    workspace_member_ui_preferences_view,
)

urlpatterns = [
    path(
        '<uuid:workspace_id>/me/ui-preferences/',
        workspace_member_ui_preferences_view,
        name='workspace_member_ui_preferences',
    ),
    path('<uuid:workspace_id>/settings/', settings.workspace_settings_view, name='workspace_settings'),
    path(
        '<uuid:workspace_id>/public-hosts/',
        public_hosts.workspace_public_hosts_view,
        name='workspace_public_hosts',
    ),
    path(
        '<uuid:workspace_id>/public-hosts/<uuid:host_id>/',
        public_hosts.workspace_public_host_detail_view,
        name='workspace_public_host_detail',
    ),
    path(
        '<uuid:workspace_id>/public-hosts/<uuid:host_id>/verify/',
        public_hosts.workspace_public_host_verify_view,
        name='workspace_public_host_verify',
    ),
    path(
        '<uuid:workspace_id>/public-hosts/<uuid:host_id>/regenerate-token/',
        public_hosts.workspace_public_host_regenerate_token_view,
        name='workspace_public_host_regenerate_token',
    ),
    path(
        '<uuid:workspace_id>/icp-config/',
        icp_config.workspace_icp_config_view,
        name='workspace_icp_config',
    ),
    path(
        '<uuid:workspace_id>/icp-profiles/',
        icp_profiles.icp_profiles_view,
        name='workspace_icp_profiles',
    ),
    path(
        '<uuid:workspace_id>/icp-profiles/<uuid:profile_id>/',
        icp_profiles.icp_profile_detail_view,
        name='workspace_icp_profile_detail',
    ),
    path(
        '<uuid:workspace_id>/icp-profiles/<uuid:profile_id>/set-default/',
        icp_profiles.icp_profile_set_default_view,
        name='workspace_icp_profile_set_default',
    ),
    path(
        '<uuid:workspace_id>/icp-options/',
        icp_options.icp_options_view,
        name='workspace_icp_options',
    ),
    path(
        '<uuid:workspace_id>/icp-options/<uuid:option_id>/',
        icp_options.icp_option_detail_view,
        name='workspace_icp_option_detail',
    ),
    path(
        '<uuid:workspace_id>/company-profile/',
        icp_profiles.company_profile_view,
        name='workspace_company_profile',
    ),
    path(
        '<uuid:workspace_id>/competitors/',
        icp_profiles.competitors_view,
        name='workspace_competitors',
    ),
    path(
        '<uuid:workspace_id>/competitors/<uuid:competitor_id>/',
        icp_profiles.competitor_detail_view,
        name='workspace_competitor_detail',
    ),
    path(
        '<uuid:workspace_id>/currencies/<uuid:currency_id>/set-base/',
        workspace_currencies.workspace_currency_set_base_view,
        name='workspace_currency_set_base',
    ),
    path(
        '<uuid:workspace_id>/currencies/<uuid:currency_id>/',
        workspace_currencies.workspace_currency_detail_view,
        name='workspace_currency_detail',
    ),
    path(
        '<uuid:workspace_id>/currencies/',
        workspace_currencies.workspace_currencies_list_view,
        name='workspace_currencies_list',
    ),
    path('<uuid:workspace_id>/members/', members.list_workspace_members_view, name='list_workspace_members'),
    path(
        '<uuid:workspace_id>/leave/',
        members.leave_workspace_view,
        name='leave_workspace',
    ),
    path(
        '<uuid:workspace_id>/access-requests/',
        access_requests.list_workspace_access_requests_view,
        name='list_workspace_access_requests',
    ),
    path(
        '<uuid:workspace_id>/access-requests/count/',
        access_requests.workspace_access_requests_count_view,
        name='workspace_access_requests_count',
    ),
    path(
        '<uuid:workspace_id>/access-requests/<uuid:request_id>/approve/',
        access_requests.approve_workspace_access_request_view,
        name='approve_workspace_access_request',
    ),
    path(
        '<uuid:workspace_id>/access-requests/<uuid:request_id>/decline/',
        access_requests.decline_workspace_access_request_view,
        name='decline_workspace_access_request',
    ),
    path('<uuid:workspace_id>/members/<uuid:membership_id>/', members.remove_workspace_member_view, name='remove_workspace_member'),
    path(
        '<uuid:workspace_id>/transfer-ownership/',
        ownership.transfer_workspace_ownership_view,
        name='transfer_workspace_ownership',
    ),
    path(
        '<uuid:workspace_id>/delete/eligibility/',
        workspace_deletion.workspace_deletion_eligibility_view,
        name='workspace_deletion_eligibility',
    ),
    path(
        '<uuid:workspace_id>/delete/confirm/',
        workspace_deletion.workspace_deletion_confirm_view,
        name='workspace_deletion_confirm',
    ),
    path('<uuid:workspace_id>/billing/', billing_views.workspace_billing_view, name='workspace_billing'),
    path('<uuid:workspace_id>/billing/checkout/', billing_views.workspace_billing_checkout_view, name='workspace_billing_checkout'),
    path(
        '<uuid:workspace_id>/billing/change-plan/',
        billing_views.workspace_billing_change_plan_view,
        name='workspace_billing_change_plan',
    ),
    path(
        '<uuid:workspace_id>/billing/credit-packs/checkout/',
        billing_views.workspace_billing_credit_pack_checkout_view,
        name='workspace_billing_credit_pack_checkout',
    ),
    path(
        '<uuid:workspace_id>/billing/credit-packs/confirm/',
        billing_views.workspace_billing_credit_pack_confirm_view,
        name='workspace_billing_credit_pack_confirm',
    ),
    path('<uuid:workspace_id>/billing/portal/', billing_views.workspace_billing_portal_view, name='workspace_billing_portal'),
    path('setup/company/', onboarding.create_company_view, name='create_company'),
    path('members/invite/', invite.invite_member_view, name='invite_member'),
    path('members/invitations/', invite.list_invitations_view, name='list_invitations'),
    path('members/invitations/<uuid:invitation_id>/', invite.delete_invitation_view, name='delete_invitation'),
    path('members/invitations/<uuid:invitation_id>/resend/', invite.resend_invitation_view, name='resend_invitation'),
]
