from .badge_template_views import BadgeTemplateViewSet
from django.urls import path
from .views import (
    EventListCreateView,
    EventDetailView,
    EventApplyLandingTemplateView,
    EventLandingRefineFromPromptView,
    EventLandingAiChatView,
    EventCompleteView,
    EventReopenView,
    EventActivityLogView,
    SyncAllEventsView,
    EventAssetGroupViewSet,
)
from .discovery_views import (
    CreateEventFromDiscoveredView,
    DiscoveredEventDetailView,
    DiscoveredEventListView,
    DiscoveredEventPrefillView,
    DiscoveredEventRefreshView,
    DiscoveredEventReviewView,
    DiscoveredEventSaveView,
    DiscoveredEventSearchView,
    DiscoveryJobDetailView,
    DiscoveredEventSubmitDirectoryBatchView,
)
from .directory_views import (
    EventDirectoryEntrySaveView,
    EventDirectoryPrefillView,
    EventDirectoryRecommendView,
    EventDirectorySuggestView,
)
from .top_performers_views import EventTopPerformersView
from .lead_audience_views import EventLeadAudienceStatsView
from .lead_summary_stats_views import EventLeadSummaryStatsView
from .checkin_stats_views import EventCheckinStatsView
from .exhibitor_views import (
    EventExhibitorDetailView,
    EventExhibitorListCreateView,
    ExhibitorLeadListView,
    ExhibitorMemberDetailView,
    ExhibitorMemberResendView,
    ExhibitorTeamView,
)
from .external_order_views import (
    ExternalOrderCancelView,
    ExternalOrderCreateView,
    ExternalOrderDetailView,
)
from .ticketing_views import (
    BoothPackageDetailView,
    BoothPackageListCreateView,
    OrderDetailView,
    OrderListView,
    OrderRefundView,
    OrderTicketRefundView,
    RefundRequestDecisionView,
    RefundRequestListView,
    PayoutAccountView,
    PromoCodeDetailView,
    PromoCodeListCreateView,
    TicketSalesSummaryView,
    TicketTypeDetailView,
    TicketTypeListCreateView,
)
from .hosting_views import (
    AttendanceScanView,
    AttendanceUndoView,
    EventCheckInAnalyticsView,
    EventCheckInView,
    EventHostingCheckinCodeView,
    EventHostingSettingsView,
    EventHostingStatsView,
    EventParticipantBulkView,
    EventParticipantDetailView,
    EventParticipantExportView,
    EventParticipantListCreateView,
)
from .agenda_views import (
    EventAgendaDayDetailView,
    EventAgendaDayListCreateView,
    EventAgendaOverviewView,
    EventAgendaSessionDetailView,
    EventAgendaSessionListCreateView,
    EventSessionSpeakerDetailView,
    EventSessionSpeakerListCreateView,
    EventSpeakerDetailView,
    EventSpeakerListCreateView,
)
from .activation_views import (
    EventActivationAttendeesView,
    EventActivationDetailView,
    EventActivationLeadStatsView,
    EventActivationListCreateView,
)
from .note_views import EventNoteDetailView, EventNoteListCreateView
from .intelligence_views import (
    EventIntelligenceApplySignalsView,
    EventIntelligenceEnrichView,
    EventIntelligenceImportView,
    EventIntelligenceListView,
)
from apps.pre_event_signals.api.views import (
    BulkApproveSignalsView,
    BulkEnrichSignalsView,
    ConfirmSpeakersView,
    ConvertSignalToLeadView,
    DiscoverSpeakersView,
    EnrichSignalView,
    PreEventSignalConfigView,
    RunScrapeView,
    SignalAccuracyReportView,
    SignalSummaryView,
    SocialSignalDetailView,
    SocialSignalListView,
)
from apps.pre_event_signals.api.prospect_views import (
    ProspectSuggestionConvertView,
    ProspectSuggestionDismissView,
    ProspectSuggestionListView,
    ProspectSuggestionRefreshView,
    ProspectSuggestionUnlockView,
)

urlpatterns = [
    path('', EventListCreateView.as_view(), name='event-list-create'),
    path('badge-templates/', BadgeTemplateViewSet.as_view({'get': 'list', 'post': 'create'}), name='badge-template-list'),
    path('badge-templates/<uuid:pk>/', BadgeTemplateViewSet.as_view({
        'get': 'retrieve', 'patch': 'partial_update', 'put': 'update', 'delete': 'destroy',
    }), name='badge-template-detail'),
    path('ai-suggested/', DiscoveredEventListView.as_view(), name='event-ai-suggested'),
    path('discovered/refresh/', DiscoveredEventRefreshView.as_view(), name='event-discovered-refresh'),
    path('discovered/search/', DiscoveredEventSearchView.as_view(), name='event-discovered-search'),
    path(
        'discovery-jobs/<uuid:job_id>/',
        DiscoveryJobDetailView.as_view(),
        name='event-discovery-job',
    ),
    path(
        'discovered/submit-directory/',
        DiscoveredEventSubmitDirectoryBatchView.as_view(),
        name='event-discovered-submit-directory-batch',
    ),
    path('discovered/<uuid:pk>/save/', DiscoveredEventSaveView.as_view(), name='event-discovered-save'),
    path(
        'discovered/<uuid:pk>/review/',
        DiscoveredEventReviewView.as_view(),
        name='event-discovered-review',
    ),
    path(
        'discovered/<uuid:pk>/prefill/',
        DiscoveredEventPrefillView.as_view(),
        name='event-discovered-prefill',
    ),
    path('discovered/<uuid:pk>/', DiscoveredEventDetailView.as_view(), name='event-discovered-detail'),
    path(
        'from-discovered/<uuid:discovered_id>/',
        CreateEventFromDiscoveredView.as_view(),
        name='event-from-discovered',
    ),
    path(
        'directory/suggest/',
        EventDirectorySuggestView.as_view(),
        name='event-directory-suggest',
    ),
    path(
        'directory/recommend/',
        EventDirectoryRecommendView.as_view(),
        name='event-directory-recommend',
    ),
    path(
        'directory/<uuid:entry_id>/save/',
        EventDirectoryEntrySaveView.as_view(),
        name='event-directory-save',
    ),
    path(
        'directory/<uuid:entry_id>/prefill/',
        EventDirectoryPrefillView.as_view(),
        name='event-directory-prefill',
    ),
    path('sync-all/', SyncAllEventsView.as_view(), name='event-sync-all'),
    path('<uuid:pk>/', EventDetailView.as_view(), name='event-detail'),
    path(
        '<uuid:pk>/landing/apply-template/',
        EventApplyLandingTemplateView.as_view(),
        name='event-apply-landing-template',
    ),
    path(
        '<uuid:pk>/landing/refine-from-prompt/',
        EventLandingRefineFromPromptView.as_view(),
        name='event-landing-refine-from-prompt',
    ),
    path(
        '<uuid:pk>/landing/ai-chat/',
        EventLandingAiChatView.as_view(),
        name='event-landing-ai-chat',
    ),
    path('<uuid:pk>/complete/', EventCompleteView.as_view(), name='event-complete'),
    path('<uuid:pk>/reopen/', EventReopenView.as_view(), name='event-reopen'),
    path(
        '<uuid:event_id>/activity-log/',
        EventActivityLogView.as_view(),
        name='event-activity-log',
    ),
    path(
        '<uuid:event_id>/notes/',
        EventNoteListCreateView.as_view(),
        name='event-note-list-create',
    ),
    path(
        '<uuid:event_id>/notes/<uuid:note_id>/',
        EventNoteDetailView.as_view(),
        name='event-note-detail',
    ),
    path(
        '<uuid:event_id>/signal-config/discover-speakers/',
        DiscoverSpeakersView.as_view(),
        name='event-signal-discover-speakers',
    ),
    path(
        '<uuid:event_id>/signal-config/confirm-speakers/',
        ConfirmSpeakersView.as_view(),
        name='event-signal-confirm-speakers',
    ),
    path(
        '<uuid:event_id>/signal-config/',
        PreEventSignalConfigView.as_view(),
        name='event-signal-config',
    ),
    path(
        '<uuid:event_id>/intelligence/',
        EventIntelligenceListView.as_view(),
        name='event-intelligence-list',
    ),
    path(
        '<uuid:event_id>/intelligence/import-from-directory/',
        EventIntelligenceImportView.as_view(),
        name='event-intelligence-import',
    ),
    path(
        '<uuid:event_id>/intelligence/apply-to-signals/',
        EventIntelligenceApplySignalsView.as_view(),
        name='event-intelligence-apply-signals',
    ),
    path(
        '<uuid:event_id>/intelligence/<uuid:entity_id>/enrich/',
        EventIntelligenceEnrichView.as_view(),
        name='event-intelligence-enrich',
    ),
    path(
        '<uuid:event_id>/prospect-suggestions/',
        ProspectSuggestionListView.as_view(),
        name='event-prospect-suggestions',
    ),
    path(
        '<uuid:event_id>/prospect-suggestions/refresh/',
        ProspectSuggestionRefreshView.as_view(),
        name='event-prospect-suggestions-refresh',
    ),
    path(
        '<uuid:event_id>/prospect-suggestions/<uuid:suggestion_id>/unlock/',
        ProspectSuggestionUnlockView.as_view(),
        name='event-prospect-suggestion-unlock',
    ),
    path(
        '<uuid:event_id>/prospect-suggestions/<uuid:suggestion_id>/convert-to-lead/',
        ProspectSuggestionConvertView.as_view(),
        name='event-prospect-suggestion-convert',
    ),
    path(
        '<uuid:event_id>/prospect-suggestions/<uuid:suggestion_id>/dismiss/',
        ProspectSuggestionDismissView.as_view(),
        name='event-prospect-suggestion-dismiss',
    ),
    path(
        '<uuid:event_id>/signals/summary/',
        SignalSummaryView.as_view(),
        name='event-signal-summary',
    ),
    path(
        '<uuid:event_id>/signals/accuracy-report/',
        SignalAccuracyReportView.as_view(),
        name='event-signal-accuracy-report',
    ),
    path(
        '<uuid:event_id>/signals/run-scrape/',
        RunScrapeView.as_view(),
        name='event-signal-run-scrape',
    ),
    path(
        '<uuid:event_id>/signals/bulk-enrich/',
        BulkEnrichSignalsView.as_view(),
        name='event-signal-bulk-enrich',
    ),
    path(
        '<uuid:event_id>/signals/<uuid:signal_id>/enrich/',
        EnrichSignalView.as_view(),
        name='event-signal-enrich',
    ),
    path(
        '<uuid:event_id>/signals/bulk-approve/',
        BulkApproveSignalsView.as_view(),
        name='event-signal-bulk-approve',
    ),
    path(
        '<uuid:event_id>/signals/<uuid:signal_id>/convert-to-lead/',
        ConvertSignalToLeadView.as_view(),
        name='event-signal-convert-to-lead',
    ),
    path(
        '<uuid:event_id>/signals/<uuid:signal_id>/',
        SocialSignalDetailView.as_view(),
        name='event-signal-detail',
    ),
    path(
        '<uuid:event_id>/signals/',
        SocialSignalListView.as_view(),
        name='event-signal-list',
    ),
    path(
        '<uuid:event_id>/top-performers/',
        EventTopPerformersView.as_view(),
        name='event-top-performers',
    ),
    path(
        '<uuid:event_id>/lead-audience-stats/',
        EventLeadAudienceStatsView.as_view(),
        name='event-lead-audience-stats',
    ),
    path(
        '<uuid:event_id>/lead-summary-stats/',
        EventLeadSummaryStatsView.as_view(),
        name='event-lead-summary-stats',
    ),
    path(
        '<uuid:event_id>/checkin-stats/',
        EventCheckinStatsView.as_view(),
        name='event-checkin-stats',
    ),
    path(
        '<uuid:event_id>/activations/',
        EventActivationListCreateView.as_view(),
        name='event-activations-list',
    ),
    path(
        '<uuid:event_id>/activations/lead-stats/',
        EventActivationLeadStatsView.as_view(),
        name='event-activations-lead-stats',
    ),
    path(
        '<uuid:event_id>/activations/<uuid:pk>/',
        EventActivationDetailView.as_view(),
        name='event-activations-detail',
    ),
    path(
        '<uuid:event_id>/activations/<uuid:pk>/attendees/',
        EventActivationAttendeesView.as_view(),
        name='event-activations-attendees',
    ),

    # Asset Groups (Folders)
    path('<uuid:event_id>/asset-groups/', EventAssetGroupViewSet.as_view({
        'get': 'list', 
        'post': 'create'
    }), name='event-asset-groups-list'),
    path('<uuid:event_id>/asset-groups/<uuid:pk>/', EventAssetGroupViewSet.as_view({
        'get': 'retrieve', 
        'delete': 'destroy'
    }), name='event-asset-groups-detail'),

    # Hosting: registration settings, attendees and check-in (owned events)
    path('attendance/scan/', AttendanceScanView.as_view(), name='attendance-scan'),
    path('attendance/undo/', AttendanceUndoView.as_view(), name='attendance-undo'),
    path(
        '<uuid:event_id>/hosting/settings/',
        EventHostingSettingsView.as_view(),
        name='event-hosting-settings',
    ),
    path(
        '<uuid:event_id>/hosting/stats/',
        EventHostingStatsView.as_view(),
        name='event-hosting-stats',
    ),
    path(
        '<uuid:event_id>/hosting/checkin-analytics/',
        EventCheckInAnalyticsView.as_view(),
        name='event-hosting-checkin-analytics',
    ),
    path(
        '<uuid:event_id>/hosting/checkin-code/',
        EventHostingCheckinCodeView.as_view(),
        name='event-hosting-checkin-code',
    ),
    path(
        '<uuid:event_id>/participants/',
        EventParticipantListCreateView.as_view(),
        name='event-participants-list',
    ),
    path(
        '<uuid:event_id>/participants/bulk/',
        EventParticipantBulkView.as_view(),
        name='event-participants-bulk',
    ),
    path(
        '<uuid:event_id>/participants/export/',
        EventParticipantExportView.as_view(),
        name='event-participants-export',
    ),
    path(
        '<uuid:event_id>/participants/<uuid:participant_id>/',
        EventParticipantDetailView.as_view(),
        name='event-participants-detail',
    ),
    path(
        '<uuid:event_id>/check-in/',
        EventCheckInView.as_view(),
        name='event-check-in',
    ),

    # Ticketing (owned events)
    path('payouts/', PayoutAccountView.as_view(), name='event-payout-account'),
    path('<uuid:event_id>/ticket-types/', TicketTypeListCreateView.as_view(), name='event-ticket-types'),
    path(
        '<uuid:event_id>/ticket-types/<uuid:ticket_type_id>/',
        TicketTypeDetailView.as_view(),
        name='event-ticket-type-detail',
    ),
    path('<uuid:event_id>/promo-codes/', PromoCodeListCreateView.as_view(), name='event-promo-codes'),
    path(
        '<uuid:event_id>/promo-codes/<uuid:promo_code_id>/',
        PromoCodeDetailView.as_view(),
        name='event-promo-code-detail',
    ),
    # Tickets sold and paid on the organiser's own website (server-to-server, access token)
    path('<uuid:event_id>/external-orders/', ExternalOrderCreateView.as_view(), name='event-external-orders'),
    path(
        '<uuid:event_id>/external-orders/<str:external_order_id>/',
        ExternalOrderDetailView.as_view(),
        name='event-external-order-detail',
    ),
    path(
        '<uuid:event_id>/external-orders/<str:external_order_id>/cancel/',
        ExternalOrderCancelView.as_view(),
        name='event-external-order-cancel',
    ),
    path('<uuid:event_id>/orders/', OrderListView.as_view(), name='event-orders'),
    path('<uuid:event_id>/orders/<uuid:order_id>/', OrderDetailView.as_view(), name='event-order-detail'),
    path('<uuid:event_id>/orders/<uuid:order_id>/refund/', OrderRefundView.as_view(), name='event-order-refund'),
    path('<uuid:event_id>/tickets/summary/', TicketSalesSummaryView.as_view(), name='event-ticket-summary'),
    path(
        '<uuid:event_id>/orders/<uuid:order_id>/tickets/<uuid:participant_id>/refund/',
        OrderTicketRefundView.as_view(),
        name='event-order-ticket-refund',
    ),
    path('<uuid:event_id>/refund-requests/', RefundRequestListView.as_view(), name='event-refund-requests'),
    path(
        '<uuid:event_id>/refund-requests/<uuid:request_id>/<str:decision>/',
        RefundRequestDecisionView.as_view(),
        name='event-refund-request-decision',
    ),
    path('<uuid:event_id>/booth-packages/', BoothPackageListCreateView.as_view(), name='event-booth-packages'),
    path(
        '<uuid:event_id>/booth-packages/<uuid:package_id>/',
        BoothPackageDetailView.as_view(),
        name='event-booth-package-detail',
    ),

    # Exhibitors & sponsors (owned events)
    path(
        '<uuid:event_id>/exhibitors/',
        EventExhibitorListCreateView.as_view(),
        name='event-exhibitors-list',
    ),
    path(
        '<uuid:event_id>/exhibitors/<uuid:exhibitor_id>/',
        EventExhibitorDetailView.as_view(),
        name='event-exhibitors-detail',
    ),
    path(
        '<uuid:event_id>/exhibitors/<uuid:exhibitor_id>/team/',
        ExhibitorTeamView.as_view(),
        name='event-exhibitors-team',
    ),
    path(
        '<uuid:event_id>/exhibitors/<uuid:exhibitor_id>/team/<uuid:member_id>/',
        ExhibitorMemberDetailView.as_view(),
        name='event-exhibitors-team-detail',
    ),
    path(
        '<uuid:event_id>/exhibitors/<uuid:exhibitor_id>/team/<uuid:member_id>/resend/',
        ExhibitorMemberResendView.as_view(),
        name='event-exhibitors-team-resend',
    ),
    path(
        '<uuid:event_id>/exhibitors/<uuid:exhibitor_id>/leads/',
        ExhibitorLeadListView.as_view(),
        name='event-exhibitors-leads',
    ),

    # Agenda & speakers (owned events)
    path(
        '<uuid:event_id>/agenda/',
        EventAgendaOverviewView.as_view(),
        name='event-agenda-overview',
    ),
    path(
        '<uuid:event_id>/speakers/',
        EventSpeakerListCreateView.as_view(),
        name='event-speakers-list',
    ),
    path(
        '<uuid:event_id>/speakers/<uuid:speaker_id>/',
        EventSpeakerDetailView.as_view(),
        name='event-speakers-detail',
    ),
    path(
        '<uuid:event_id>/agenda/days/',
        EventAgendaDayListCreateView.as_view(),
        name='event-agenda-days-list',
    ),
    path(
        '<uuid:event_id>/agenda/days/<uuid:day_id>/',
        EventAgendaDayDetailView.as_view(),
        name='event-agenda-days-detail',
    ),
    path(
        '<uuid:event_id>/agenda/sessions/',
        EventAgendaSessionListCreateView.as_view(),
        name='event-agenda-sessions-list',
    ),
    path(
        '<uuid:event_id>/agenda/sessions/<uuid:session_id>/',
        EventAgendaSessionDetailView.as_view(),
        name='event-agenda-sessions-detail',
    ),
    path(
        '<uuid:event_id>/agenda/sessions/<uuid:session_id>/speakers/',
        EventSessionSpeakerListCreateView.as_view(),
        name='event-session-speakers-list',
    ),
    path(
        '<uuid:event_id>/agenda/sessions/<uuid:session_id>/speakers/<uuid:assignment_id>/',
        EventSessionSpeakerDetailView.as_view(),
        name='event-session-speakers-detail',
    ),
]
