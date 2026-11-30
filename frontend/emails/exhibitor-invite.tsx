import * as React from 'react';
import { StudioLayout, STitle, SText, SPrimaryButton, SUrlBox, SWsCard, SDivider } from './components/StudioLayout';

interface ExhibitorInviteEmailProps {
  exhibitor_name?:  string;
  event_name?:      string;
  organizer_name?:  string;
  role?:            string;
  invite_link?:     string;
  invitee_email?:   string;
}

export default function ExhibitorInviteEmail({
  exhibitor_name = 'Kumo Labs',
  event_name     = 'Product Summit 2026',
  organizer_name = 'Acme Events',
  role           = 'Staff',
  invite_link    = 'https://share.pana.space/exhibitor/invite/SAMPLE',
  invitee_email  = 'you@example.com',
}: ExhibitorInviteEmailProps) {
  return (
    <StudioLayout preview={`You're invited to the ${exhibitor_name} booth at ${event_name}.`} eyebrow="Exhibitor">
      <STitle>Join your booth team</STitle>
      <SText>
        <strong style={{ color: '#000' }}>{organizer_name}</strong> has added you to the{' '}
        <strong style={{ color: '#000' }}>{exhibitor_name}</strong> booth at {event_name}. Accept the invitation
        to set your password and start capturing leads at the event.
      </SText>
      <SWsCard name={exhibitor_name} role={role} email={`Invitation sent to ${invitee_email}`} />
      <SPrimaryButton href={invite_link}>Accept invitation →</SPrimaryButton>
      <SUrlBox label="Invite Link" url={invite_link} />
      <SDivider />
      <SText muted>
        This invitation was sent to <strong style={{ color: '#555' }}>{invitee_email}</strong>.
        If you weren't expecting this, you can safely ignore it.
      </SText>
    </StudioLayout>
  );
}

ExhibitorInviteEmail.PreviewProps = {
  exhibitor_name: 'Kumo Labs',
  event_name:     'Product Summit 2026',
  organizer_name: 'Acme Events',
  role:           'Staff',
  invite_link:    'https://share.pana.space/exhibitor/invite/SAMPLE',
  invitee_email:  'you@example.com',
} as ExhibitorInviteEmailProps;
