import * as React from 'react';
import { BareboneLayout, BTitle, BText, BButton, BUrlBox, BInfoBox, BDivider, BRAND } from './components/BareboneLayout';

interface PasswordResetEmailProps {
  reset_link?: string;
}

export default function PasswordResetEmail({
  reset_link = 'https://app.pana.space/reset-password?token=SAMPLE',
}: PasswordResetEmailProps) {
  return (
    <BareboneLayout preview="Reset your Pana Space password — link expires in 1 hour.">
      <BTitle>Reset your password</BTitle>
      <BText>
        We received a request to reset the password on your Pana Space account.
        Click the button below to choose a new one.
      </BText>
      <BInfoBox variant="info">
        ⏱ This link expires in <strong>1 hour</strong>. After that, you'll need to submit a new request.
      </BInfoBox>
      <BButton href={reset_link}>Reset password →</BButton>
      <BUrlBox label="Reset Link" url={reset_link} />
      <BDivider />
      <BText muted>
        Didn't request a password reset? You can safely ignore this email — your password won't change.
      </BText>
    </BareboneLayout>
  );
}

PasswordResetEmail.PreviewProps = {
  reset_link: 'https://app.pana.space/reset-password?token=SAMPLE',
} as PasswordResetEmailProps;
