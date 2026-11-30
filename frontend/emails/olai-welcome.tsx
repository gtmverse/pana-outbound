import * as React from 'react';
import { Link } from '@react-email/components';
import { StudioLayout, STitle, SText, SPrimaryButton, BRAND } from './components/StudioLayout';

interface OlaiWelcomeEmailProps {
  first_name?: string;
  dashboard_url?: string;
  signature_url?: string;
}

export default function OlaiWelcomeEmail({
  first_name = 'there',
  dashboard_url = BRAND.appUrl,
  signature_url = '',
}: OlaiWelcomeEmailProps) {
  return (
    <StudioLayout
      preview="Your card is live. Here's what to do next."
      eyebrow="Welcome"
      logoSrc={BRAND.olaiLogoWhiteUrl}
      logoAlt="Pana Olai"
      logoWidth={200}
      logoHeight={102}
    >
      <STitle>Hi {first_name},</STitle>
      <SText>Welcome to Pana Olai. Your card is live and ready to share.</SText>
      <SText>Share it with a QR code or link wherever you meet people.</SText>
      <SText>
        People don&apos;t need the app to open it, and they can share their details back with you
        right from your card. At your next event, use the scanner to save paper business cards and
        event badges.
      </SText>
      <SText>
        Every contact you add stays in your Contacts Hub, with your notes and follow-up reminders.
        Your plan includes 100 credits a month for scanning and contact enrichment, and you&apos;ll
        see the cost before you use any.
      </SText>
      <SPrimaryButton href={dashboard_url}>Go to your dashboard</SPrimaryButton>
      <SText>
        You can also add your card to your email signature from the{' '}
        {signature_url ? (
          <Link href={signature_url} style={{ color: '#f97316', textDecoration: 'underline' }}>
            brand kit
          </Link>
        ) : (
          'brand kit'
        )}
        .
      </SText>
      <SText>Questions? Just reply.</SText>
      <SText>Team Pana</SText>
    </StudioLayout>
  );
}

OlaiWelcomeEmail.PreviewProps = {
  first_name: 'Alex',
  dashboard_url: 'https://olai.pana.space/events/ws/home',
  signature_url: 'https://olai.pana.space/events/ws/email-signature',
} as OlaiWelcomeEmailProps;
