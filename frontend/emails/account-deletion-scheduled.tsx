import * as React from 'react';
import { BareboneLayout, BTitle, BText, BButton, BUrlBox, BInfoBox, BDateBlock } from './components/BareboneLayout';

interface AccountDeletionScheduledEmailProps {
  scheduled_at?: string;
  cancel_link?:  string;
}

export default function AccountDeletionScheduledEmail({
  scheduled_at = '25 June 2026, 12:00 UTC',
  cancel_link  = 'https://app.pana.space/cancel-deletion?token=SAMPLE',
}: AccountDeletionScheduledEmailProps) {
  return (
    <BareboneLayout preview="Your Pana Space account is scheduled for deletion — you have 7 days to cancel.">
      <BTitle>Your account is scheduled for deletion</BTitle>
      <BText>Your Pana Space account will be permanently deleted on:</BText>
      <BDateBlock date={scheduled_at} />
      <BText>
        After this date, all your account data — events, leads, team members, and settings —
        will be permanently removed and cannot be recovered.
      </BText>
      <BInfoBox variant="warning">
        You have <strong>7 days</strong> to cancel this deletion.
      </BInfoBox>
      <BButton href={cancel_link}>Cancel account deletion →</BButton>
      <BUrlBox label="Cancel Link" url={cancel_link} />
    </BareboneLayout>
  );
}

AccountDeletionScheduledEmail.PreviewProps = {
  scheduled_at: '25 June 2026, 12:00 UTC',
  cancel_link:  'https://app.pana.space/cancel-deletion?token=SAMPLE',
} as AccountDeletionScheduledEmailProps;
