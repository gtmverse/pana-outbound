import * as React from 'react';
import { Link } from '@react-email/components';
import { BareboneLayout, BTitle, BText, BInfoBox, BOtpBlock, BDivider, BRAND } from './components/BareboneLayout';

interface AccountDeletionOtpEmailProps {
  code?: string;
}

export default function AccountDeletionOtpEmail({
  code = '482 916',
}: AccountDeletionOtpEmailProps) {
  return (
    <BareboneLayout preview="Confirm your Pana Space account deletion — verification code inside.">
      <BTitle>Confirm account deletion</BTitle>
      <BInfoBox variant="warning">
        ⚠️ <strong>This action is permanent.</strong> Deleting your account removes all events, leads, and data. This cannot be undone.
      </BInfoBox>
      <BText>
        Enter the code below in the app to confirm you want to permanently delete your account.
      </BText>
      <BOtpBlock code={code} />
      <BDivider />
      <BText muted>
        Didn't request this? Your account may be at risk —{' '}
        <strong>change your password immediately</strong> and contact{' '}
        <Link href={`mailto:${BRAND.supportEmail}`} style={{ color: '#888' }}>{BRAND.supportEmail}</Link>.
      </BText>
    </BareboneLayout>
  );
}

AccountDeletionOtpEmail.PreviewProps = {
  code: '482 916',
} as AccountDeletionOtpEmailProps;
