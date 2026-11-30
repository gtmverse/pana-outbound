import * as React from 'react';
import { BareboneLayout, BTitle, BText, BButton, BUrlBox, BInfoBox, BDateBlock, BDivider } from './components/BareboneLayout';

interface WorkspaceDeletionScheduledOwnerEmailProps {
  workspace_name?: string;
  scheduled_at?:   string;
  cancel_link?:    string;
  member_count?:   number;
}

export default function WorkspaceDeletionScheduledOwnerEmail({
  workspace_name = 'Acme Events',
  scheduled_at   = '25 June 2026, 12:00 UTC',
  cancel_link    = 'https://app.pana.space/workspace/cancel-deletion?token=SAMPLE',
  member_count   = 5,
}: WorkspaceDeletionScheduledOwnerEmailProps) {
  return (
    <BareboneLayout preview={`${workspace_name} is scheduled for deletion — you have 7 days to cancel.`}>
      <BTitle>{workspace_name} is scheduled for deletion</BTitle>
      <BText>
        You've scheduled <strong style={{ color: '#0a0a0a' }}>{workspace_name}</strong> for
        permanent deletion. It will be deleted on:
      </BText>
      <BDateBlock date={scheduled_at} />
      <BInfoBox variant="warning">
        ⚠️ This will permanently remove all events, leads, forms, and settings.{' '}
        <strong>{member_count} member{member_count !== 1 ? 's' : ''}</strong> will lose access
        and have been notified. This cannot be undone.
      </BInfoBox>
      <BText>
        You have <strong style={{ color: '#0a0a0a' }}>7 days</strong> to cancel before deletion
        runs. Changed your mind?
      </BText>
      <BButton href={cancel_link}>Cancel workspace deletion →</BButton>
      <BUrlBox label="Cancel Link" url={cancel_link} />
      <BDivider />
      <BText muted>
        If you didn't schedule this deletion, secure your account immediately and contact support.
      </BText>
    </BareboneLayout>
  );
}

WorkspaceDeletionScheduledOwnerEmail.PreviewProps = {
  workspace_name: 'Acme Events',
  scheduled_at:   '25 June 2026, 12:00 UTC',
  cancel_link:    'https://app.pana.space/workspace/cancel-deletion?token=SAMPLE',
  member_count:   5,
} as WorkspaceDeletionScheduledOwnerEmailProps;
