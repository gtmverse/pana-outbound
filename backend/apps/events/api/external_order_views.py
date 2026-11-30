"""Server-to-server API for tickets sold and paid on the organiser's own website.

The organiser's site calls these with a workspace access token
(`Authorization: Bearer pat_…`) after the buyer has paid there. We then issue the
tickets exactly like a checkout on our pages: attendees, confirmation email with
QR codes, CRM leads and organiser alerts. No money moves through us.

    POST /api/v1/<workspace_id>/events/<event_id>/external-orders/
    GET  /api/v1/<workspace_id>/events/<event_id>/external-orders/<external_order_id>/
    POST /api/v1/<workspace_id>/events/<event_id>/external-orders/<external_order_id>/cancel/
"""

import logging

from django.shortcuts import get_object_or_404
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.events.models.hosting import EventTicketOrder
from apps.events.services import hosting, ticketing
from common.mixins import EventContentPermissionMixin

from .hosting_views import _owned_event

logger = logging.getLogger(__name__)


def _error(exc: ticketing.TicketingError, http_status=status.HTTP_400_BAD_REQUEST):
    body = {"detail": exc.message, "code": exc.code}
    if exc.field:
        body["field"] = exc.field
    return Response(body, status=http_status)


def external_order_payload(order: EventTicketOrder) -> dict:
    return {
        "id": str(order.id),
        "number": order.number,
        "external_order_id": order.external_order_id,
        "status": order.status,
        "event_id": str(order.event_id),
        "workspace_id": str(order.workspace_id),
        "currency": order.currency,
        "total_cents": order.total_cents,
        "tax_cents": order.tax_cents,
        "refunded_cents": order.refunded_cents,
        "payment": order.external_payment or {},
        "buyer": {
            "first_name": order.buyer_first_name,
            "last_name": order.buyer_last_name,
            "email": order.buyer_email,
            "phone": order.buyer_phone,
        },
        "order_url": ticketing.order_url(order),
        "paid_at": order.paid_at.isoformat() if order.paid_at else None,
        "created_at": order.created_at.isoformat() if order.created_at else None,
        "tickets": [
            {
                "id": str(p.id),
                "first_name": p.first_name,
                "last_name": p.last_name,
                "email": p.email,
                "ticket_type": p.ticket_type.name if p.ticket_type_id else "",
                "status": p.status,
                "ticket_code": p.ticket_code,
                "ticket_url": hosting.portal_url(p),
            }
            for p in order.participants.select_related("ticket_type", "event__workspace").order_by("created_at")
        ],
    }


class _ExternalOrderBase(EventContentPermissionMixin, APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get_required_permission_action(self):
        return "edit" if self.request.method == "POST" else "read"

    def _order(self, event, external_order_id):
        return get_object_or_404(
            EventTicketOrder,
            event=event,
            provider=EventTicketOrder.Provider.EXTERNAL,
            external_order_id=external_order_id,
        )


class ExternalOrderCreateView(_ExternalOrderBase):
    """Record a paid order from the organiser's site and issue its tickets.

    201 when the order is new; 200 with the same order when `external_order_id`
    was already recorded, so retries are safe.
    """

    def post(self, request, workspace_id, event_id):
        event = _owned_event(workspace_id, event_id)
        payload = request.data if isinstance(request.data, dict) else {}
        try:
            order, created = ticketing.record_external_order(event, payload)
        except ticketing.TicketingError as exc:
            return _error(exc)
        if created:
            logger.info("External order %s recorded as %s for event %s", order.external_order_id, order.number, event.id)
        body = external_order_payload(order)
        body["created"] = created
        return Response(body, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)


class ExternalOrderDetailView(_ExternalOrderBase):
    def get(self, request, workspace_id, event_id, external_order_id):
        event = _owned_event(workspace_id, event_id)
        return Response(external_order_payload(self._order(event, external_order_id)))


class ExternalOrderCancelView(_ExternalOrderBase):
    """The sale was refunded or cancelled on the organiser's site: cancel its tickets."""

    def post(self, request, workspace_id, event_id, external_order_id):
        event = _owned_event(workspace_id, event_id)
        order = self._order(event, external_order_id)
        try:
            order = ticketing.cancel_external_order(order)
        except ticketing.TicketingError as exc:
            return _error(exc)
        return Response(external_order_payload(order))
