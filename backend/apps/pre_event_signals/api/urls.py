from django.urls import path

from apps.pre_event_signals.api.views import (
    ApplySignalWeightOverridesView,
    SignalWeightSuggestionsView,
)

urlpatterns = [
    path(
        "weight-suggestions/",
        SignalWeightSuggestionsView.as_view(),
        name="signal-weight-suggestions",
    ),
    path(
        "apply-weight-overrides/",
        ApplySignalWeightOverridesView.as_view(),
        name="signal-apply-weight-overrides",
    ),
]
