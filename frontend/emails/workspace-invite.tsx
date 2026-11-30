import * as React from 'react';
import { StudioLayout, STitle, SText, SPrimaryButton, SUrlBox, SWsCard, SDivider } from './components/StudioLayout';

interface WorkspaceInviteEmailProps {
  workspace_name?:  string;
  invited_by_name?: string;
  role?:            string;
  invite_link?:     string;
  invitee_email?:   string;
}

export default function WorkspaceInviteEmail({
  workspace_name  = 'Acme Events',
  invited_by_name = 'Jordan Lee',
  role            = 'Member',
  invite_link     = 'https://app.pana.space/invite?token=SAMPLE',
  invitee_email   = 'you@example.com',
}: WorkspaceInviteEmailProps) {
  return (
    <StudioLayout preview={`${invited_by_name} has invited you to join ${workspace_name} on Pana Space.`} eyebrow="Workspace">
      <STitle>You've been invited</STitle>
      <SText>
        <strong style={{ color: '#000' }}>{invited_by_name}</strong> has invited you to join
        their workspace on Pana Space.
      </SText>
      <SWsCard name={workspace_name} role={role} email={`Invitation sent to ${invitee_email}`} />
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

WorkspaceInviteEmail.PreviewProps = {
  workspace_name:  'Acme Events',
  invited_by_name: 'Jordan Lee',
  role:            'Member',
  invite_link:     'https://app.pana.space/invite?token=SAMPLE',
  invitee_email:   'you@example.com',
} as WorkspaceInviteEmailProps;
