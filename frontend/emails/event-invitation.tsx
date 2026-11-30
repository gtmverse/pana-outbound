import * as React from 'react';
import { StudioLayout, STitle, SText, SPrimaryButton } from './components/StudioLayout';

interface EventInvitationEmailProps {
  name?:            string;
  event_name?:      string;
  event_when?:      string;
  event_where?:     string;
  invite_link?:     string;
}

export default function EventInvitationEmail({
  name        = 'Asha',
  event_name  = 'Product Summit 2026',
  event_when  = '12 March 2026, 10:00',
  event_where = 'Bengaluru',
  invite_link = 'https://share.pana.space/e/SAMPLE?invite=TOKEN',
}: EventInvitationEmailProps) {
  return (
    <StudioLayout preview={`You're invited to ${event_name}`} eyebrow="Invitation">
      <STitle>You&apos;re invited to {event_name}</STitle>
      <SText>
        Hi {name}, you have been invited to {event_name}
        {event_when ? ` on ${event_when}` : ''}
        {event_where ? ` at ${event_where}` : ''}. This event is invite only: use the button below to register.
        The link is personal, so please don&apos;t forward it.
      </SText>
      <SPrimaryButton href={invite_link}>Register →</SPrimaryButton>
    </StudioLayout>
  );
}

EventInvitationEmail.PreviewProps = {
  name: 'Asha',
  event_name: 'Product Summit 2026',
  event_when: '12 March 2026, 10:00',
  event_where: 'Bengaluru',
  invite_link: 'https://share.pana.space/e/SAMPLE?invite=TOKEN',
} as EventInvitationEmailProps;
