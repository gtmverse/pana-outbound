from django.contrib import admin
from django.urls import path, include
from django.http import HttpResponse, JsonResponse
from django.db import connection
from django.core.cache import cache
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView


def health(request):
    return HttpResponse('OK')


def health_ready(request):
    checks = {}
    try:
        with connection.cursor() as cursor:
            cursor.execute('SELECT 1')
        checks['database'] = 'ok'
    except Exception:
        checks['database'] = 'error'

    try:
        cache.set('health_ready_probe', '1', 5)
        checks['redis'] = 'ok' if cache.get('health_ready_probe') == '1' else 'error'
    except Exception:
        checks['redis'] = 'error'

    ready = all(value == 'ok' for value in checks.values())
    return JsonResponse(
        {'status': 'ready' if ready else 'not_ready', 'checks': checks},
        status=200 if ready else 503,
    )


urlpatterns = [
    path('admin/', admin.site.urls),
    path('health/', health, name='health'),
    path('health/ready/', health_ready, name='health-ready'),
    path('healthz/', health),
    # Versioned API (see project/api/ and docs/API_VERSIONING.md)
    path('api/v1/', include('project.api.v1.urls')),
    # path('api/v2/', include('project.api.v2.urls')),  # enable when v2 launches
    path('api/public/', include('project.api.public_urls')),
    # Legacy web aliases — prefer /api/v1/users/auth/... for new clients
    path('api/', include('apps.users.urls')),
    path('webhook/whatsapp/', include('apps.whatsapp.api.urls')),
]

from django.conf import settings
from django.conf.urls.static import static

if settings.DEBUG:
    urlpatterns += [
        path('api/schema/', SpectacularAPIView.as_view(), name='schema'),
        path('api/docs/', SpectacularSwaggerView.as_view(url_name='schema'), name='swagger-ui'),
    ]
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)

if settings.DEBUG and getattr(settings, 'SMTP_ALLOW_LOCAL_HOSTS', False):
    from apps.outbound.api.dev_views import simulate_inbound_reply

    urlpatterns += [path('api/dev/mail/inbound/', simulate_inbound_reply, name='dev-mail-inbound')]
