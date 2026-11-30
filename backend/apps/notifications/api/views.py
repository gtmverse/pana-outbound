from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from django.db.models import Count, Q
from django.utils import timezone

from apps.notifications.models import (
    Notification,
    NotificationPreference,
    NotificationUserSettings,
)
from apps.notifications.api.serializers import NotificationSerializer
from common.decorators import workspace_member_required


@api_view(['GET'])
@permission_classes([IsAuthenticated])
@workspace_member_required
def list_notifications(request, workspace_id):
    """
    GET /api/v1/<workspace_id>/notifications/
    Query params: category, is_read (true/false), is_archived (true/false), page, page_size
    """
    qs = Notification.objects.filter(
        workspace_id=workspace_id,
        recipient=request.user,
    ).select_related('actor')

    category = request.query_params.get('category')
    if category:
        qs = qs.filter(category=category)

    is_read = request.query_params.get('is_read')
    if is_read is not None:
        qs = qs.filter(is_read=is_read.lower() == 'true')

    is_archived = request.query_params.get('is_archived')
    if is_archived is not None:
        qs = qs.filter(is_archived=is_archived.lower() == 'true')
    else:
        qs = qs.filter(is_archived=False)

    qs = qs.order_by('-updated_at', '-created_at')

    try:
        page = max(int(request.query_params.get('page', 1)), 1)
    except (TypeError, ValueError):
        page = 1

    try:
        page_size = max(min(int(request.query_params.get('page_size', 20)), 50), 1)
    except (TypeError, ValueError):
        page_size = 20

    start = (page - 1) * page_size
    end = start + page_size

    total = qs.count()
    notifications = qs[start:end]

    serializer = NotificationSerializer(notifications, many=True)
    return Response({
        'results': serializer.data,
        'count': total,
        'page': page,
        'page_size': page_size,
        'has_next': end < total,
    })


@api_view(['GET'])
@permission_classes([IsAuthenticated])
@workspace_member_required
def unread_count(request, workspace_id):
    """
    GET /api/v1/<workspace_id>/notifications/unread-count/
    Returns total unread count and breakdown by category.
    """
    qs = Notification.objects.filter(
        workspace_id=workspace_id,
        recipient=request.user,
        is_read=False,
        is_archived=False,
    )

    total = qs.count()
    by_category = dict(
        qs.values_list('category').annotate(cnt=Count('id')).values_list('category', 'cnt')
    )

    return Response({
        'count': total,
        'by_category': by_category,
    })


@api_view(['PATCH'])
@permission_classes([IsAuthenticated])
@workspace_member_required
def mark_read(request, workspace_id, notification_id):
    """PATCH /api/v1/<workspace_id>/notifications/<id>/read/"""
    updated = Notification.objects.filter(
        id=notification_id,
        workspace_id=workspace_id,
        recipient=request.user,
    ).update(is_read=True, read_at=timezone.now())

    if not updated:
        return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
    return Response({'status': 'ok'})


@api_view(['POST'])
@permission_classes([IsAuthenticated])
@workspace_member_required
def mark_all_read(request, workspace_id):
    """
    POST /api/v1/<workspace_id>/notifications/mark-all-read/
    Optional body: { "category": "task" }
    """
    qs = Notification.objects.filter(
        workspace_id=workspace_id,
        recipient=request.user,
        is_read=False,
    )
    category = request.data.get('category')
    if category:
        qs = qs.filter(category=category)

    count = qs.update(is_read=True, read_at=timezone.now())
    return Response({'status': 'ok', 'count': count})


@api_view(['PATCH'])
@permission_classes([IsAuthenticated])
@workspace_member_required
def archive_notification(request, workspace_id, notification_id):
    """PATCH /api/v1/<workspace_id>/notifications/<id>/archive/"""
    updated = Notification.objects.filter(
        id=notification_id,
        workspace_id=workspace_id,
        recipient=request.user,
    ).update(is_archived=True, archived_at=timezone.now())

    if not updated:
        return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
    return Response({'status': 'ok'})


@api_view(['DELETE'])
@permission_classes([IsAuthenticated])
@workspace_member_required
def delete_notification(request, workspace_id, notification_id):
    """DELETE /api/v1/<workspace_id>/notifications/<id>/"""
    deleted, _ = Notification.objects.filter(
        id=notification_id,
        workspace_id=workspace_id,
        recipient=request.user,
    ).delete()

    if not deleted:
        return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
    return Response(status=status.HTTP_204_NO_CONTENT)


ALL_CATEGORIES = [c[0] for c in Notification.CATEGORY_CHOICES]


def _get_or_create_user_settings(user, workspace_id):
    settings_obj, _ = NotificationUserSettings.objects.get_or_create(
        user=user,
        workspace_id=workspace_id,
        defaults={'daily_digest_enabled': True},
    )
    return settings_obj


def _category_preferences(user, workspace_id):
    existing = {
        p.category: p
        for p in NotificationPreference.objects.filter(
            user=user,
            workspace_id=workspace_id,
        )
    }
    result = []
    for cat in ALL_CATEGORIES:
        if cat not in existing:
            pref = NotificationPreference.objects.create(
                user=user,
                workspace_id=workspace_id,
                category=cat,
                in_app_enabled=True,
            )
            existing[cat] = pref
        result.append({
            'category': cat,
            'in_app_enabled': existing[cat].in_app_enabled,
            'email_enabled': existing[cat].email_enabled,
        })
    return result


@api_view(['GET', 'PATCH'])
@permission_classes([IsAuthenticated])
@workspace_member_required
def notification_preferences(request, workspace_id):
    """
    GET  /api/v1/<workspace_id>/notifications/preferences/
         Returns { daily_digest_enabled, categories: [{ category, in_app_enabled, email_enabled }] }.

    PATCH /api/v1/<workspace_id>/notifications/preferences/
          Body: { categories?: [{ category, in_app_enabled, email_enabled }], daily_digest_enabled?: bool }
          Legacy list body [{ category, in_app_enabled }] still supported.
    """
    if request.method == 'GET':
        user_settings = _get_or_create_user_settings(request.user, workspace_id)
        return Response({
            'daily_digest_enabled': user_settings.daily_digest_enabled,
            'categories': _category_preferences(request.user, workspace_id),
        })

    updates = request.data
    daily_digest_enabled = None
    category_updates = updates

    if isinstance(updates, dict):
        if 'daily_digest_enabled' in updates:
            value = updates.get('daily_digest_enabled')
            if not isinstance(value, bool):
                return Response(
                    {'detail': 'daily_digest_enabled must be a boolean.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            daily_digest_enabled = value
        if 'categories' in updates:
            category_updates = updates.get('categories')
        elif 'daily_digest_enabled' in updates and 'categories' not in updates:
            category_updates = None

    if daily_digest_enabled is not None:
        user_settings = _get_or_create_user_settings(request.user, workspace_id)
        user_settings.daily_digest_enabled = daily_digest_enabled
        user_settings.save(update_fields=['daily_digest_enabled', 'updated_at'])

    if category_updates is None:
        return Response({'status': 'ok'})

    if not isinstance(category_updates, list):
        return Response(
            {'detail': 'Expected categories to be a list of { category, in_app_enabled, email_enabled? } objects.'},
            status=status.HTTP_400_BAD_REQUEST,
        )

    errors = []
    for item in category_updates:
        cat = item.get('category')
        enabled = item.get('in_app_enabled')
        email_enabled = item.get('email_enabled')
        if cat not in ALL_CATEGORIES or not isinstance(enabled, bool):
            errors.append({'category': cat, 'error': 'Invalid category or in_app_enabled value.'})
            continue
        defaults = {'in_app_enabled': enabled}
        if isinstance(email_enabled, bool):
            defaults['email_enabled'] = email_enabled
        NotificationPreference.objects.update_or_create(
            user=request.user,
            workspace_id=workspace_id,
            category=cat,
            defaults=defaults,
        )

    if errors:
        return Response({'detail': 'Some entries were invalid.', 'errors': errors},
                        status=status.HTTP_400_BAD_REQUEST)
    return Response({'status': 'ok'})
