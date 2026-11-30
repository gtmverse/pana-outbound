from django.urls import include, path
from .bootstrap import dashboard_bootstrap_view
from .kpis import dashboard_kpis_view
from .charts import dashboard_charts_view
from .top_performers import dashboard_top_performers_view

urlpatterns = [
    path("bootstrap/", dashboard_bootstrap_view, name="dashboard-bootstrap"),
    path("kpis/", dashboard_kpis_view, name="dashboard-kpis"),
    path("charts/", dashboard_charts_view, name="dashboard-charts"),
    path(
        "top-performers/",
        dashboard_top_performers_view,
        name="dashboard-top-performers",
    ),
    # Personal feed (leads assigned to the requesting user) — separate from
    # the workspace-wide endpoints above.
    path("my-tasks/", include("apps.dashboard.api.my_tasks.urls")),
    path("insights/", include("apps.dashboard.api.insights.urls")),
    path("reports/", include("apps.dashboard.api.reports.urls")),
]
