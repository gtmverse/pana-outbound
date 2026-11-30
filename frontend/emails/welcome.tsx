import * as React from 'react';
import { StudioLayout, STitle, SText, SPrimaryButton, SUrlBox, SDivider } from './components/StudioLayout';
import { BRAND } from './components/StudioLayout';

interface WelcomeEmailProps {
  name?:    string;
  app_url?: string;
}

export default function WelcomeEmail({
  name    = 'Alex',
  app_url = BRAND.appUrl,
}: WelcomeEmailProps) {
  return (
    <StudioLayout preview={`Welcome to Pana Space, ${name} — your account is ready.`} eyebrow="Account">
      <STitle>You're in, {name} 🎉</STitle>
      <SText>
        Your Pana Space account is ready. Start capturing leads, managing events, and growing
        your network — everything you need is waiting on your dashboard.
      </SText>
      <SPrimaryButton href={app_url}>Go to dashboard →</SPrimaryButton>
      <SUrlBox label="Dashboard URL" url={app_url} />
      <SDivider />
      <SText muted>If you didn't create this account, you can safely ignore this email.</SText>
    </StudioLayout>
  );
}

WelcomeEmail.PreviewProps = {
  name:    'Alex',
  app_url: 'https://app.pana.space',
} as WelcomeEmailProps;
