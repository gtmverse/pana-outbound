import * as React from 'react';
import { Link } from '@react-email/components';
import { BareboneLayout, BTitle, BText, BButton, BInfoBox, BDivider, BRAND } from './components/BareboneLayout';

interface AccountDeletionCancelledEmailProps {
  app_url?: string;
}

export default function AccountDeletionCancelledEmail({
  app_url = BRAND.appUrl,
}: AccountDeletionCancelledEmailProps) {
  return (
    <BareboneLayout preview="Account deletion cancelled — your Pana Space account is fully active.">
      <BTitle>Your account is safe ✓</BTitle>
      <BInfoBox variant="success">
        ✓ Account deletion has been cancelled. Your account is fully active.
      </BInfoBox>
      <BText>
        We've cancelled the scheduled deletion of your Pana Space account. Everything is back to
        normal — all your data, events, and team settings are intact.
      </BText>
      <BButton href={app_url}>Go to dashboard →</BButton>
      <BDivider />
      <BText muted>
        If you didn't cancel this yourself, contact{' '}
        <Link href={`mailto:${BRAND.supportEmail}`} style={{ color: '#888' }}>{BRAND.supportEmail}</Link> immediately.
      </BText>
    </BareboneLayout>
  );
}

AccountDeletionCancelledEmail.PreviewProps = {
  app_url: 'https://app.pana.space',
} as AccountDeletionCancelledEmailProps;
