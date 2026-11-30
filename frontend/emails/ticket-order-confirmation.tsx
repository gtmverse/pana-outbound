import * as React from 'react';
import { StudioLayout, STitle, SText, SPrimaryButton, SGhostButton, SInfoBox, SDivider } from './components/StudioLayout';

interface TicketLink {
  name?: string;
  ticket_type?: string;
  link?: string;
  /** Inline QR image, e.g. "cid:ticket-qr-1" (attached by the backend). */
  qr_src?: string;
}

interface TicketOrderConfirmationEmailProps {
  buyer_name?:    string;
  event_name?:    string;
  order_number?:  string;
  total?:         string;
  order_link?:    string;
  receipt_link?:  string;
  tickets?:       TicketLink[];
  kind?:          'tickets' | 'booth';
  booth_package?: string;
  company_name?:  string;
}

export default function TicketOrderConfirmationEmail({
  buyer_name    = 'Asha',
  event_name    = 'Product Summit 2026',
  order_number  = 'ORD-1A2B3C4D',
  total         = 'USD 120.00',
  order_link    = 'https://share.pana.space/orders/ORD-1A2B3C4D?token=SAMPLE',
  receipt_link  = '',
  tickets       = [{ name: 'Asha Rao', ticket_type: 'General admission', link: 'https://share.pana.space/my/SAMPLE' }],
  kind          = 'tickets',
  booth_package = '',
  company_name  = '',
}: TicketOrderConfirmationEmailProps) {
  if (kind === 'booth') {
    return (
      <StudioLayout preview={`Your booth at ${event_name} is booked — order ${order_number}`} eyebrow="Exhibitor booth">
        <STitle>Your booth at {event_name} is booked</STitle>
        <SText>
          Hi {buyer_name}, thanks for booking <strong style={{ color: '#000' }}>{booth_package || 'a booth'}</strong>
          {company_name ? ` for ${company_name}` : ''} (order {order_number}, {total}).
        </SText>
        <SInfoBox variant="success">
          We&apos;ve sent you a separate invitation to the exhibitor portal. Set your password there to add your booth
          team and capture leads at the event.
        </SInfoBox>
        <SPrimaryButton href={order_link}>View your order →</SPrimaryButton>
        {receipt_link ? <SGhostButton href={receipt_link}>Download receipt</SGhostButton> : null}
      </StudioLayout>
    );
  }
  return (
    <StudioLayout preview={`Your tickets for ${event_name} — order ${order_number}`} eyebrow="Tickets">
      <STitle>You're going to {event_name}</STitle>
      <SText>
        Hi {buyer_name}, thanks for your order <strong style={{ color: '#000' }}>{order_number}</strong> ({total}).
        Show the QR code below at check-in. Each ticket also has its own page with the same code.
      </SText>
      <SInfoBox variant="success">
        {tickets.map((t, i) => (
          <div key={i} style={{ marginBottom: i === tickets.length - 1 ? 0 : 8 }}>
            <strong>{t.name}</strong>
            {t.ticket_type ? ` · ${t.ticket_type}` : ''}
            {t.qr_src ? (
              <>
                <br />
                <img
                  src={t.qr_src}
                  alt={`Check-in QR code for ${t.name}`}
                  width={160}
                  height={160}
                  style={{ display: 'block', margin: '8px 0', borderRadius: 8, border: '1px solid #e2e8f0' }}
                />
              </>
            ) : null}
            {t.link ? (
              <>
                <br />
                <a href={t.link} style={{ color: '#ff5400' }}>Open ticket →</a>
              </>
            ) : null}
          </div>
        ))}
      </SInfoBox>
      <SPrimaryButton href={order_link}>View your order →</SPrimaryButton>
      {receipt_link ? <SGhostButton href={receipt_link}>Download receipt</SGhostButton> : null}
      <SDivider />
      <SText muted>Forward each ticket link to the person it belongs to. Anyone with the link can see the ticket.</SText>
    </StudioLayout>
  );
}

TicketOrderConfirmationEmail.PreviewProps = {
  buyer_name: 'Asha',
  event_name: 'Product Summit 2026',
  order_number: 'ORD-1A2B3C4D',
  total: 'USD 120.00',
  order_link: 'https://share.pana.space/orders/ORD-1A2B3C4D?token=SAMPLE',
  receipt_link: 'https://share.pana.space/orders/ORD-1A2B3C4D/receipt?token=SAMPLE',
  tickets: [{ name: 'Asha Rao', ticket_type: 'General admission', link: 'https://share.pana.space/my/SAMPLE' }],
} as TicketOrderConfirmationEmailProps;
