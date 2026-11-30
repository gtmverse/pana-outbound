import * as React from 'react';
import { BareboneLayout, BTitle, BText, BInfoBox, BDateBlock, BDivider, BRAND } from './components/BareboneLayout';
import { Link } from '@react-email/components';

interface WorkspaceDeletionScheduledMemberEmailProps {
  workspace_name?:  string;
  scheduled_at?:    string;
  deleted_by_name?: string;
}

export default function WorkspaceDeletionScheduledMemberEmail({
  workspace_name  = 'Acme Events',
  scheduled_at    = '25 June 2026, 12:00 UTC',
  deleted_by_name = 'Jordan Lee',
}: WorkspaceDeletionScheduledMemberEmailProps) {
  return (
    <BareboneLayout preview={`${workspace_name} is scheduled for deletion on ${scheduled_at}.`}>
      <BTitle>{workspace_name} is scheduled for deletion</BTitle>
      <BText>
        <strong style={{ color: '#0a0a0a' }}>{deleted_by_name}</strong>, the owner of{' '}
        <strong style={{ color: '#0a0a0a' }}>{workspace_name}</strong>, has scheduled this
        workspace for permanent deletion on:
      </BText>
      <BDateBlock date={scheduled_at} />
      <BInfoBox variant="warning">
        After this date, all events, leads, team data, and settings will be permanently removed
        and cannot be recovered.
      </BInfoBox>
      <BText>
        Your personal Pana Space account is unaffected. If you believe this is a mistake,
        contact the workspace owner or reach out to{' '}
        <Link href={`mailto:${BRAND.supportEmail}`} style={{ color: '#888' }}>{BRAND.supportEmail}</Link>.
      </BText>
      <BDivider />
      <BText muted>
        You're receiving this because you're a member of {workspace_name}.
      </BText>
    </BareboneLayout>
  );
}

WorkspaceDeletionScheduledMemberEmail.PreviewProps = {
  workspace_name:  'Acme Events',
  scheduled_at:    '25 June 2026, 12:00 UTC',
  deleted_by_name: 'Jordan Lee',
} as WorkspaceDeletionScheduledMemberEmailProps;
