# Selling tickets on your own website

Use this API when buyers pay for tickets on **your own website** (your own Razorpay, Stripe or other payment gateway) and you want Pana to issue the tickets.

After your site confirms a payment, it calls Pana once. Pana then:

- creates the attendees on the event,
- emails the buyer a confirmation with **one check-in QR code per ticket**,
- gives each attendee their own ticket page (`/my/<code>`) with the same QR code,
- adds each ticket holder to the CRM as a lead (source "ticket"),
- alerts the event organisers about the sale.

No money moves through Pana. Your site keeps issuing its own receipts and handling refunds.

## Before you start

1. **The event must be an owned event in Pana.** You need its workspace ID and event ID, both in the event's URL in the Pana app: `/events/<workspace_id>/<event_id>`.
2. **Create an access token** in Pana under workspace settings → Developers → Access tokens. It starts with `pat_`.
   - Keep it on your server only. Never put it in browser JavaScript.
   - The token acts as the person who created it, and that person needs edit rights on events.
   - Tokens expire (90 days by default). Note the expiry date and rotate the token before then.
3. **Optional: create ticket types in Pana** with the same names as on your site, such as "VIP" or "Early bird". If the event has ticket types in Pana, every ticket you send must match one of them by name (case-insensitive) or by ID, so sales reports are accurate. If the event has none, any label is accepted and shown in the email.

## Record a paid order

```
POST https://<api-host>/api/v1/<workspace_id>/events/<event_id>/external-orders/
Authorization: Bearer pat_…
Content-Type: application/json
```

```json
{
  "external_order_id": "WEB-1001",
  "payment": {
    "provider": "razorpay",
    "payment_id": "pay_N1abc",
    "reference": "optional, e.g. your invoice number",
    "amount_cents": 500000,
    "tax_cents": 76271,
    "currency": "INR",
    "paid_at": "2026-11-21T10:00:00+05:30"
  },
  "buyer": { "first_name": "Asha", "last_name": "Rao", "email": "asha@example.com", "phone": "+91 90000 00000" },
  "attendees": [
    { "first_name": "Asha", "last_name": "Rao", "email": "asha@example.com", "ticket_type": "VIP" },
    { "first_name": "Ravi", "email": "ravi@example.com", "company": "Kumo", "job_title": "CTO", "ticket_type": "VIP" }
  ]
}
```

| Field | Required | Notes |
|---|---|---|
| `external_order_id` | Yes | Your order ID, up to 120 characters, with no `/`. Must be unique per event. |
| `payment.amount_cents` | Yes | The total paid, in the smallest unit: paise for INR, cents for USD. ₹5,000.00 is `500000`. |
| `payment.currency` | Yes | A 3-letter code such as `INR`. Defaults to the event's currency. |
| `payment.tax_cents` | No | The tax included in the amount. |
| `payment.provider`, `payment_id`, `reference`, `paid_at` | No | Stored with the order for your reconciliation. |
| `buyer.first_name`, `buyer.email` | Yes | The confirmation email goes to the buyer. |
| `attendees` | No | One entry per ticket, at most 100. If you leave it out, the buyer gets one ticket. Each attendee needs a first name and a unique email; the first attendee falls back to the buyer's details. |
| `attendees[].ticket_type` | No | A ticket type name or ID; see "Before you start" above. You can also set one `ticket_type` at the top level to apply to all attendees. |

**Responses**

- `201 Created`: the order was recorded and the tickets issued. The response includes `number` (the Pana order number), `order_url` and, for each ticket, `ticket_code` and `ticket_url`. You can show these links on your own confirmation page.
- `200 OK` with `"created": false`: an order with this `external_order_id` already exists. Nothing new is issued and no email is sent again. **Retrying is therefore always safe**, for example after a timeout.
- `400`: the request was invalid. The body has `detail` (a readable message), `code` and usually `field`. Codes:
  - `external_order_id`
  - `buyer_details`
  - `attendee_details`
  - `attendee_count`
  - `duplicate_attendee`
  - `ticket_type`
  - `amount`
  - `currency`
  - `not_owned_event`
- `401`: the token is missing, invalid or expired.
- `403`: the token belongs to another workspace, or its owner can't edit events.

## Look up an order

```
GET /api/v1/<workspace_id>/events/<event_id>/external-orders/<external_order_id>/
```

Returns the same body as above. Use it to check ticket status or show the ticket links again.

## Cancel or refund an order

If you refund or cancel the sale on your site, tell Pana so the tickets stop working at check-in:

```
POST /api/v1/<workspace_id>/events/<event_id>/external-orders/<external_order_id>/cancel/
```

This cancels every ticket in the order and frees the seats. A paid order is marked `refunded`, and a free one `cancelled`. Calling it again does nothing. The refund itself still happens in your own payment gateway.

## Good practice

- Call the API from your **server**, after your gateway confirms the payment (for example in your Razorpay `payment.captured` webhook handler), not from the buyer's browser.
- If the call fails with a timeout or a 5xx error, retry with the same `external_order_id`.
- Attendees can't request refunds through Pana for these orders, because refunds happen on your site. Organisers can still cancel tickets in the Pana app.
- Seat limits in Pana are not enforced for these orders, because the buyer has already paid. Keep your site's stock in step with the event's capacity.

## Example (curl)

```bash
curl -X POST "https://<api-host>/api/v1/$WORKSPACE_ID/events/$EVENT_ID/external-orders/" \
  -H "Authorization: Bearer $PANA_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"external_order_id":"WEB-1001","payment":{"amount_cents":250000,"currency":"INR","payment_id":"pay_N1abc"},"buyer":{"first_name":"Asha","email":"asha@example.com"}}'
```
