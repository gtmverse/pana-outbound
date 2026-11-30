import * as React from 'react';
import { BareboneLayout, BTitle, BText, BButton, BUrlBox, BInfoBox, BDivider } from './components/BareboneLayout';

interface ExhibitorPasswordResetEmailProps {
  reset_link?: string;
}

export default function ExhibitorPasswordResetEmail({
  reset_link = 'https://share.pana.space/exhibitor/reset/SAMPLE',
}: ExhibitorPasswordResetEmailProps) {
  return (
    <BareboneLayout preview="Reset your exhibitor password — link expires in 1 hour.">
      <BTitle>Reset your exhibitor password</BTitle>
      <BText>
        We received a request to reset the password for your exhibitor account. Click the button below to
        choose a new one.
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

ExhibitorPasswordResetEmail.PreviewProps = {
  reset_link: 'https://share.pana.space/exhibitor/reset/SAMPLE',
} as ExhibitorPasswordResetEmailProps;
