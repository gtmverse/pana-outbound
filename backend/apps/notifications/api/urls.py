from django.urls import path
from . import views

urlpatterns = [
    path('', views.list_notifications, name='notification-list'),
    path('unread-count/', views.unread_count, name='notification-unread-count'),
    path('mark-all-read/', views.mark_all_read, name='notification-mark-all-read'),
    path('preferences/', views.notification_preferences, name='notification-preferences'),
    path('<uuid:notification_id>/read/', views.mark_read, name='notification-mark-read'),
    path('<uuid:notification_id>/archive/', views.archive_notification, name='notification-archive'),
    path('<uuid:notification_id>/', views.delete_notification, name='notification-delete'),
]
