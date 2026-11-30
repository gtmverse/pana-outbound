import * as React from 'react';
import { StudioLayout, STitle, SText, SPrimaryButton, SDivider } from './components/StudioLayout';

interface TicketTransferredEmailProps {
  holder_name?: string;
  from_name?:   string;
  event_name?:  string;
  ticket_type?: string;
  ticket_link?: string;
}

export default function TicketTransferredEmail({
  holder_name = 'Ravi',
  from_name   = 'Asha Rao',
  event_name  = 'Product Summit 2026',
  ticket_type = 'General admission',
  ticket_link = 'https://share.pana.space/my/SAMPLE',
}: TicketTransferredEmailProps) {
  return (
    <StudioLayout preview={`${from_name} sent you a ticket for ${event_name}`} eyebrow="Tickets">
      <STitle>You have a ticket for {event_name}</STitle>
      <SText>
        Hi {holder_name}, {from_name || 'the ticket holder'} transferred their
        {ticket_type ? ` ${ticket_type}` : ''} ticket to you. Your ticket page has the QR code to show at check-in.
      </SText>
      <SPrimaryButton href={ticket_link}>Open your ticket →</SPrimaryButton>
      <SDivider />
      <SText muted>Anyone with this link can see the ticket, so keep it to yourself.</SText>
    </StudioLayout>
  );
}

TicketTransferredEmail.PreviewProps = {
  holder_name: 'Ravi',
  from_name: 'Asha Rao',
  event_name: 'Product Summit 2026',
  ticket_type: 'General admission',
  ticket_link: 'https://share.pana.space/my/SAMPLE',
} as TicketTransferredEmailProps;
