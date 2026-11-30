import * as React from 'react';
import { StudioLayout, STitle, SText, SPrimaryButton, SInfoBox } from './components/StudioLayout';

interface RefundRequestUpdateEmailProps {
  holder_name?: string;
  event_name?:  string;
  approved?:    boolean;
  amount?:      string;
  note?:        string;
  ticket_link?: string;
}

export default function RefundRequestUpdateEmail({
  holder_name = 'Asha',
  event_name  = 'Product Summit 2026',
  approved    = true,
  amount      = 'USD 49.00',
  note        = '',
  ticket_link = 'https://share.pana.space/my/SAMPLE',
}: RefundRequestUpdateEmailProps) {
  return (
    <StudioLayout
      preview={approved ? `Your refund for ${event_name} is on its way` : `Update on your refund request for ${event_name}`}
      eyebrow="Tickets"
    >
      <STitle>{approved ? 'Your refund is on its way' : 'Your refund request was declined'}</STitle>
      <SText>
        Hi {holder_name},{' '}
        {approved
          ? `the organiser of ${event_name} approved your request${amount ? ` and refunded ${amount}` : ''}. Your ticket is now cancelled. Refunds usually reach your account in 5–10 business days.`
          : `the organiser of ${event_name} declined your refund request. Your ticket is still valid.`}
      </SText>
      {note ? <SInfoBox variant={approved ? 'success' : 'info'}>Note from the organiser: {note}</SInfoBox> : null}
      {!approved ? <SPrimaryButton href={ticket_link}>Open your ticket →</SPrimaryButton> : null}
    </StudioLayout>
  );
}

RefundRequestUpdateEmail.PreviewProps = {
  holder_name: 'Asha',
  event_name: 'Product Summit 2026',
  approved: true,
  amount: 'USD 49.00',
  note: '',
  ticket_link: 'https://share.pana.space/my/SAMPLE',
} as RefundRequestUpdateEmailProps;
