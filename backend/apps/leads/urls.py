# event-management/backend/apps/leads/urls.py
from django.urls import path, include
from .views import (
    LeadListCreateView,
    LeadDetailView,
    PersonDetailView,
    PersonEventHistoryView,
    DemoBookingCreateView,
    LeadTasksView,
    LeadDemosView,
    LeadActivityLogView,
    LeadPreEventSignalsView,
    LeadEnrichmentView,
    LeadRecordEnrichmentView,
    BulkLeadImportView,
    BulkLeadImportEnrichmentStatusView,
    BulkLeadEnrichView,
    BulkLeadImportPreviewView,
    BulkLeadDeleteView,
    BulkLeadAssignView,
    LeadExportView,
    LeadOcrView,
    LeadQuickLeadView,
    LeadAssetGroupViewSet,
    LeadCardScanBatchCreateView,
    LeadCardScanBatchDetailView,
    LeadCardScanPresignView,
    LeadCardScanBatchStartView,
)
from apps.leads.api.crm_push_views import BulkLeadPushCrmView, LeadPushCrmView
from apps.leads.api.lead_source_views import LeadSourceListView
from apps.leads.api.note_views import LeadNoteDetailView, LeadNoteListCreateView
from .api import demo_bookings

urlpatterns = [
    # Workspace-level leads (all leads in workspace)
    path('', LeadListCreateView.as_view(), name='workspace-leads'),
    
    # Sources list API
    path('sources/', LeadSourceListView.as_view(), name='lead-sources-list'),
    path('sources', LeadSourceListView.as_view(), name='lead-sources-list-no-slash'),
    
    # OCR - workspace-level (no event) and event-scoped
    # Support both 'ocr' and 'ocr/' to avoid 405 when mobile sends request without trailing slash
    path('ocr/', LeadOcrView.as_view(), name='lead-ocr-workspace'),
    path('ocr', LeadOcrView.as_view(), name='lead-ocr-workspace-no-slash'),
    path('events/<uuid:event_id>/leads/ocr/', LeadOcrView.as_view(), name='lead-ocr'),
    path('events/<uuid:event_id>/leads/ocr', LeadOcrView.as_view(), name='lead-ocr-no-slash'),
    path('quick-lead/', LeadQuickLeadView.as_view(), name='lead-quick-lead-workspace'),
    path('quick-lead', LeadQuickLeadView.as_view(), name='lead-quick-lead-workspace-no-slash'),
    path(
        'events/<uuid:event_id>/leads/quick-lead/',
        LeadQuickLeadView.as_view(),
        name='lead-quick-lead',
    ),
    path(
        'events/<uuid:event_id>/leads/quick-lead',
        LeadQuickLeadView.as_view(),
        name='lead-quick-lead-no-slash',
    ),
    path('bulk-ocr/', LeadCardScanBatchCreateView.as_view(), name='lead-bulk-ocr'),
    path('bulk-ocr', LeadCardScanBatchCreateView.as_view(), name='lead-bulk-ocr-no-slash'),
    path(
        'bulk-ocr/presign/',
        LeadCardScanPresignView.as_view(),
        name='lead-bulk-ocr-presign',
    ),
    path(
        'bulk-ocr/presign',
        LeadCardScanPresignView.as_view(),
        name='lead-bulk-ocr-presign-no-slash',
    ),
    path(
        'events/<uuid:event_id>/leads/bulk-ocr/',
        LeadCardScanBatchCreateView.as_view(),
        name='lead-bulk-ocr-event',
    ),
    path(
        'events/<uuid:event_id>/leads/bulk-ocr',
        LeadCardScanBatchCreateView.as_view(),
        name='lead-bulk-ocr-event-no-slash',
    ),
    path(
        'events/<uuid:event_id>/leads/bulk-ocr/presign/',
        LeadCardScanPresignView.as_view(),
        name='lead-bulk-ocr-presign-event',
    ),
    path(
        'events/<uuid:event_id>/leads/bulk-ocr/presign',
        LeadCardScanPresignView.as_view(),
        name='lead-bulk-ocr-presign-event-no-slash',
    ),
    path(
        'bulk-ocr/<uuid:batch_id>/start/',
        LeadCardScanBatchStartView.as_view(),
        name='lead-bulk-ocr-start',
    ),
    path(
        'bulk-ocr/<uuid:batch_id>/start',
        LeadCardScanBatchStartView.as_view(),
        name='lead-bulk-ocr-start-no-slash',
    ),
    path(
        'bulk-ocr/<uuid:batch_id>/',
        LeadCardScanBatchDetailView.as_view(),
        name='lead-bulk-ocr-detail',
    ),
    path(
        'bulk-ocr/<uuid:batch_id>',
        LeadCardScanBatchDetailView.as_view(),
        name='lead-bulk-ocr-detail-no-slash',
    ),
    path('enrich/', LeadEnrichmentView.as_view(), name='lead-enrich'),
    path(
        'bulk-delete/',
        BulkLeadDeleteView.as_view(),
        name='bulk-lead-delete',
    ),
    path(
        'bulk-assign/',
        BulkLeadAssignView.as_view(),
        name='bulk-lead-assign',
    ),
    path(
        'bulk-push-crm/<str:provider>/',
        BulkLeadPushCrmView.as_view(),
        name='bulk-lead-push-crm',
    ),
    path(
        'bulk-push-hubspot/',
        BulkLeadPushCrmView.as_view(),
        {'provider': 'hubspot'},
        name='bulk-lead-push-hubspot',
    ),
    path(
        'bulk-push-pipedrive/',
        BulkLeadPushCrmView.as_view(),
        {'provider': 'pipedrive'},
        name='bulk-lead-push-pipedrive',
    ),
    path(
        'bulk-push-zoho-crm/',
        BulkLeadPushCrmView.as_view(),
        {'provider': 'zoho-crm'},
        name='bulk-lead-push-zoho-crm',
    ),
    path(
        'bulk-push-microsoft-dynamics-365/',
        BulkLeadPushCrmView.as_view(),
        {'provider': 'microsoft-dynamics-365'},
        name='bulk-lead-push-microsoft-dynamics-365',
    ),
    path(
        'bulk-push-attio/',
        BulkLeadPushCrmView.as_view(),
        {'provider': 'attio'},
        name='bulk-lead-push-attio',
    ),
    path('export/', LeadExportView.as_view(), name='lead-export'),
    path(
        'bulk-import/preview/',
        BulkLeadImportPreviewView.as_view(),
        name='bulk-lead-import-preview',
    ),
    path('bulk-import/', BulkLeadImportView.as_view(), name='bulk-lead-import'),
    path(
        'bulk-import/enrichment-status/',
        BulkLeadImportEnrichmentStatusView.as_view(),
        name='bulk-lead-import-enrichment-status',
    ),
    path('bulk-enrich/', BulkLeadEnrichView.as_view(), name='bulk-lead-enrich'),
    path(
        'bulk-enrich/status/',
        BulkLeadImportEnrichmentStatusView.as_view(),
        name='bulk-lead-enrich-status',
    ),
    path(
        '<uuid:lead_id>/push-crm/<str:provider>/',
        LeadPushCrmView.as_view(),
        name='lead-push-crm',
    ),
    path(
        '<uuid:lead_id>/push-hubspot/',
        LeadPushCrmView.as_view(),
        {'provider': 'hubspot'},
        name='lead-push-hubspot',
    ),
    path(
        '<uuid:lead_id>/push-pipedrive/',
        LeadPushCrmView.as_view(),
        {'provider': 'pipedrive'},
        name='lead-push-pipedrive',
    ),
    path(
        '<uuid:lead_id>/push-zoho-crm/',
        LeadPushCrmView.as_view(),
        {'provider': 'zoho-crm'},
        name='lead-push-zoho-crm',
    ),
    path(
        '<uuid:lead_id>/push-microsoft-dynamics-365/',
        LeadPushCrmView.as_view(),
        {'provider': 'microsoft-dynamics-365'},
        name='lead-push-microsoft-dynamics-365',
    ),
    path(
        '<uuid:lead_id>/push-attio/',
        LeadPushCrmView.as_view(),
        {'provider': 'attio'},
        name='lead-push-attio',
    ),
    path(
        '<uuid:lead_id>/enrich/',
        LeadRecordEnrichmentView.as_view(),
        name='lead-record-enrich',
    ),
    path('<str:pk>/', LeadDetailView.as_view(), name='lead-detail'),
    
    # Lead-specific nested routes
    path('<uuid:lead_id>/tasks/', include('apps.tasks.api.urls')),
    path('<uuid:lead_id>/tasks-list/', LeadTasksView.as_view(), name='lead-tasks'),
    path('<uuid:lead_id>/demo-bookings/', LeadDemosView.as_view(), name='lead-demos'),
    path('<uuid:lead_id>/activity-log/', LeadActivityLogView.as_view(), name='lead-activity-log'),
    path(
        '<uuid:lead_id>/notes/',
        LeadNoteListCreateView.as_view(),
        name='lead-note-list-create',
    ),
    path(
        '<uuid:lead_id>/notes/<uuid:note_id>/',
        LeadNoteDetailView.as_view(),
        name='lead-note-detail',
    ),
    path(
        '<str:lead_id>/pre-event-signals/',
        LeadPreEventSignalsView.as_view(),
        name='lead-pre-event-signals',
    ),
    path(
        '<uuid:lead_id>/asset-groups/',
        LeadAssetGroupViewSet.as_view({'get': 'list', 'post': 'create'}),
        name='lead-asset-groups-list',
    ),
    path(
        '<uuid:lead_id>/asset-groups/<uuid:pk>/',
        LeadAssetGroupViewSet.as_view({
            'get': 'retrieve',
            'put': 'update',
            'patch': 'partial_update',
            'delete': 'destroy',
        }),
        name='lead-asset-groups-detail',
    ),

    # Person Identity
    path('persons/<uuid:pk>/', PersonDetailView.as_view(), name='person-detail'),
    path('persons/<uuid:person_id>/history/', PersonEventHistoryView.as_view(), name='person-history'),
    
    # Actions
    path('bookings/', DemoBookingCreateView.as_view(), name='book-demo'),
    
    # Demo Bookings API
    path('demo-bookings/', demo_bookings.list_demo_bookings, name='demo-bookings-list'),
    path('demo-bookings/<uuid:booking_id>/', demo_bookings.get_demo_booking, name='demo-booking-detail'),
    path('demo-bookings/<uuid:booking_id>/update/', demo_bookings.update_demo_booking, name='demo-booking-update'),
    path('demo-bookings/<uuid:booking_id>/delete/', demo_bookings.delete_demo_booking, name='demo-booking-delete'),
    path('demo-bookings/create/', demo_bookings.create_demo_booking, name='demo-booking-create'),
    path(
        'demo-bookings/check-overlap/',
        demo_bookings.check_demo_booking_overlap,
        name='demo-bookings-check-overlap',
    ),
]
