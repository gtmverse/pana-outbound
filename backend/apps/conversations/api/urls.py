from django.urls import path

from .views import (
    ConversationCardConfirmView,
    ConversationCardPresignView,
    ConversationCardScanView,
    ConversationCardView,
    ConversationCreateLeadView,
    ConversationDetailView,
    ConversationLeadView,
    ConversationListView,
    ConversationSpeakersView,
)

# Mounted at /api/v1/<workspace_id>/conversations/
urlpatterns = [
    path('', ConversationListView.as_view(), name='workspace-conversations'),
    path('<uuid:conversation_id>/', ConversationDetailView.as_view(), name='workspace-conversation-detail'),
    path('<uuid:conversation_id>/speakers/', ConversationSpeakersView.as_view(), name='workspace-conversation-speakers'),
    path('<uuid:conversation_id>/lead/', ConversationLeadView.as_view(), name='workspace-conversation-lead'),
    path('<uuid:conversation_id>/create-lead/', ConversationCreateLeadView.as_view(), name='workspace-conversation-create-lead'),
    path('<uuid:conversation_id>/card-image/', ConversationCardView.as_view(), name='workspace-conversation-card-image'),
    path('<uuid:conversation_id>/card-image/presign/', ConversationCardPresignView.as_view(), name='workspace-conversation-card-presign'),
    path('<uuid:conversation_id>/card-image/confirm/', ConversationCardConfirmView.as_view(), name='workspace-conversation-card-confirm'),
    path('<uuid:conversation_id>/card-scan/', ConversationCardScanView.as_view(), name='workspace-conversation-card-scan'),
]
