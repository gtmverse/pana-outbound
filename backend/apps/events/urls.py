from django.urls import path
from .views import EventListCreateView, EventDetailView, EventActionView

urlpatterns = [
    path('', EventListCreateView.as_view(), name='event-list-create'),
    path('<uuid:pk>/', EventDetailView.as_view(), name='event-detail'),
    path('<uuid:pk>/actions/<str:action>/', EventActionView.as_view(), name='event-action'),
]
