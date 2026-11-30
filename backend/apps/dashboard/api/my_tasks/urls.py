from django.urls import path

from .views import dashboard_my_tasks_view

urlpatterns = [
    path("", dashboard_my_tasks_view, name="dashboard-my-tasks"),
]
