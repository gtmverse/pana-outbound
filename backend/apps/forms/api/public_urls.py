from django.urls import path
from .views import PublicFormDetailView, PublicFormSubmitView

urlpatterns = [
    path('<uuid:form_id>/', PublicFormDetailView.as_view(), name='public-form-detail'),
    path('<uuid:form_id>/submit/', PublicFormSubmitView.as_view(), name='public-form-submit'),
]
