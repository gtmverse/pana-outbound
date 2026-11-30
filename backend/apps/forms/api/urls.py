from django.urls import path
from .views import (
    FormListCreateView,
    FormDetailView,
    FormPublishView,
    FormUnpublishView,
    FormDuplicateView,
    FormSubmissionsListView,
    FormSubmissionPartialUpdateView,
    FormAnalyticsView,
    FormPreviewView,
    FormSubmissionConvertToLeadView,
    FormEmailConfigView,
    FormAiStatusView,
    FormTemplateListView,
    FormCreateFromTemplateView,
    FormGenerateFromPromptView,
    FormRefineFromPromptView,
    FormAiChatView,
)

urlpatterns = [
    path('', FormListCreateView.as_view(), name='form-list-create'),
    path('ai-status/', FormAiStatusView.as_view(), name='form-ai-status'),
    path('templates/', FormTemplateListView.as_view(), name='form-template-list'),
    path(
        'from-template/',
        FormCreateFromTemplateView.as_view(),
        name='form-create-from-template',
    ),
    path(
        'generate-from-prompt/',
        FormGenerateFromPromptView.as_view(),
        name='form-generate-from-prompt',
    ),
    path('email-config/', FormEmailConfigView.as_view(), name='form-email-config'),
    path('<uuid:pk>/', FormDetailView.as_view(), name='form-detail'),
    path(
        '<uuid:pk>/refine-from-prompt/',
        FormRefineFromPromptView.as_view(),
        name='form-refine-from-prompt',
    ),
    path(
        '<uuid:pk>/ai-chat/',
        FormAiChatView.as_view(),
        name='form-ai-chat',
    ),
    path('<uuid:pk>/publish/', FormPublishView.as_view(), name='form-publish'),
    path('<uuid:pk>/unpublish/', FormUnpublishView.as_view(), name='form-unpublish'),
    path('<uuid:pk>/duplicate/', FormDuplicateView.as_view(), name='form-duplicate'),
    path('<uuid:pk>/submissions/', FormSubmissionsListView.as_view(), name='form-submissions'),
    path(
        '<uuid:pk>/submissions/<uuid:submission_id>/',
        FormSubmissionPartialUpdateView.as_view(),
        name='form-submission-update',
    ),
    path('<uuid:pk>/analytics/', FormAnalyticsView.as_view(), name='form-analytics'),
    path('<uuid:pk>/preview/', FormPreviewView.as_view(), name='form-preview'),
    path(
        '<uuid:pk>/submissions/<uuid:submission_id>/convert-to-lead/',
        FormSubmissionConvertToLeadView.as_view(),
        name='form-submission-convert-to-lead',
    ),
]
