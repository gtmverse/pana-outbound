import * as React from 'react';
import { Link } from '@react-email/components';
import { BareboneLayout, BTitle, BText, BDivider, BRAND } from './components/BareboneLayout';

export default function AccountDeletionExecutedEmail() {
  return (
    <BareboneLayout preview="Your Pana Space account has been permanently deleted.">
      <BTitle>Your account has been deleted</BTitle>
      <BText>
        Your Pana Space account and all associated data have been permanently deleted as requested.
        This includes all events, leads, team settings, and workspace data.
      </BText>
      <BDivider />
      <BText muted>
        This is a final confirmation — there is nothing more to do. If you believe this was done
        in error, contact{' '}
        <Link href={`mailto:${BRAND.supportEmail}`} style={{ color: '#888' }}>{BRAND.supportEmail}</Link>.
      </BText>
    </BareboneLayout>
  );
}
