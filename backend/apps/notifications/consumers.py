"""WebSocket consumer for real-time notification delivery."""
import json
import logging

from channels.generic.websocket import AsyncJsonWebsocketConsumer
from channels.db import database_sync_to_async

logger = logging.getLogger(__name__)


class NotificationConsumer(AsyncJsonWebsocketConsumer):
    """
    Per-user WebSocket for notification delivery.
    - On connect: authenticate and join user's channel group.
    - On receive: handle mark_read / mark_all_read commands.
    - Server pushes: send_notification called by channel_layer.group_send.
    """

    async def connect(self):
        self.user = self.scope.get('user')
        if not self.user or not self.user.is_authenticated:
            await self.close(code=4001)
            return

        self.group_name = f'notifications_{self.user.id}'
        await self.channel_layer.group_add(self.group_name, self.channel_name)

        subprotocol = None
        for proto in self.scope.get('subprotocols') or []:
            if proto.startswith('access_token.'):
                subprotocol = proto
                break
        await self.accept(subprotocol=subprotocol)

    async def disconnect(self, close_code):
        if hasattr(self, 'group_name'):
            await self.channel_layer.group_discard(self.group_name, self.channel_name)

    async def receive_json(self, content, **kwargs):
        """Handle client commands."""
        action = content.get('action')

        if action == 'mark_read':
            notification_id = content.get('notification_id')
            if notification_id:
                await self._mark_read(notification_id)
                await self.send_json({'action': 'marked_read', 'notification_id': notification_id})

        elif action == 'mark_all_read':
            category = content.get('category')
            count = await self._mark_all_read(category)
            await self.send_json({'action': 'marked_all_read', 'category': category, 'count': count})

    async def send_notification(self, event):
        """Called by channel_layer.group_send from the services layer."""
        await self.send_json({
            'type': 'notification',
            'data': event['data'],
        })

    @database_sync_to_async
    def _mark_read(self, notification_id):
        from apps.notifications.models import Notification
        from django.utils import timezone
        Notification.objects.filter(
            id=notification_id,
            recipient=self.user,
        ).update(is_read=True, read_at=timezone.now())

    @database_sync_to_async
    def _mark_all_read(self, category=None):
        from apps.notifications.models import Notification
        from django.utils import timezone
        qs = Notification.objects.filter(recipient=self.user, is_read=False)
        if category:
            qs = qs.filter(category=category)
        count = qs.update(is_read=True, read_at=timezone.now())
        return count
