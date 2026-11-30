from django.urls import path

from . import views

urlpatterns = [
    path("ai-status/", views.SocialCardAiStatusView.as_view(), name="social-cards-ai-status"),
]
