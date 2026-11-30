from django.urls import path

from .activity import insights_activity_view
from .breakdowns import insights_breakdowns_view
from .events import insights_events_view
from .export import insights_export_view
from .members import insights_members_view
from .series import insights_series_view
from .summary import insights_summary_view

urlpatterns = [
    path("summary/", insights_summary_view, name="insights-summary"),
    path("series/", insights_series_view, name="insights-series"),
    path("breakdowns/", insights_breakdowns_view, name="insights-breakdowns"),
    path("events/", insights_events_view, name="insights-events"),
    path("members/", insights_members_view, name="insights-members"),
    path("activity/", insights_activity_view, name="insights-activity"),
    path("export/", insights_export_view, name="insights-export"),
]
