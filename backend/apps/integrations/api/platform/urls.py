from django.urls import path

from apps.integrations.api import chili_piper
from apps.integrations.api.platform import catalog, connect, connection_actions, connections, sync_runs, mcp_views

urlpatterns = [
    path('mcp/status/', mcp_views.mcp_status, name='integration_mcp_status'),
    path('mcp/activity/', mcp_views.mcp_activity, name='integration_mcp_activity'),
    path('mcp/toggle/', mcp_views.mcp_toggle_connection, name='integration_mcp_toggle'),
    path('mcp/generate-token/', mcp_views.mcp_generate_token, name='integration_mcp_generate_token'),
    path('chili-piper/', chili_piper.chili_piper_status, name='chili_piper_status'),
    path('chili-piper/routers/', chili_piper.chili_piper_routers, name='chili_piper_routers'),
    path(
        'chili-piper/routers/<slug:router_slug>/people/',
        chili_piper.chili_piper_router_people,
        name='chili_piper_router_people',
    ),
    path('chili-piper/config/', chili_piper.chili_piper_config, name='chili_piper_config'),
    path('chili-piper/config/test/', chili_piper.chili_piper_config_test, name='chili_piper_config_test'),
    path('chili-piper/book/', chili_piper.chili_piper_book, name='chili_piper_book'),
    path('chili-piper/book/confirm/', chili_piper.chili_piper_book_confirm, name='chili_piper_book_confirm'),
    path('catalog/', catalog.integration_catalog, name='integration_catalog'),
    path('connections/', connections.integration_connections, name='integration_connections'),
    path('sync-runs/active/', sync_runs.workspace_active_sync_runs, name='integration_active_sync_runs'),
    path('<slug:provider_key>/connect/', connect.integration_connect, name='integration_connect'),
    path('<slug:provider_key>/callback/', connect.integration_callback, name='integration_callback'),
]
