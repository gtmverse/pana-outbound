import * as React from 'react';
import { StudioLayout, STitle, SText, SDivider } from './components/StudioLayout';

interface LeadCreatedEmailProps {
  lead_name?:    string;
  company_name?: string;
  lead_source?:  string;
  sender_name?:  string;
}

export default function LeadCreatedEmail({
  lead_name    = 'Taylor',
  company_name = 'Acme Inc',
  lead_source  = 'Business Card',
  sender_name  = 'Alex Kim',
}: LeadCreatedEmailProps) {
  return (
    <StudioLayout preview={`Thanks for connecting, ${lead_name} — we'll be in touch soon.`} eyebrow="Welcome">
      <STitle>Thanks for connecting, {lead_name}</STitle>
      <SText>Hi {lead_name},</SText>
      <SText>
        Thank you for your interest in{' '}
        <strong style={{ color: '#000' }}>{company_name}</strong>. We're glad you reached out
        via <strong style={{ color: '#000' }}>{lead_source}</strong> and look forward to
        connecting with you.
      </SText>
      <SText>
        Someone from our team will be in touch shortly. In the meantime, feel free to reply to
        this email with any questions.
      </SText>
      <SDivider />
      <SText muted>
        You're receiving this because you connected with {company_name}. This message was sent by {sender_name}.
      </SText>
    </StudioLayout>
  );
}

LeadCreatedEmail.PreviewProps = {
  lead_name:    'Taylor',
  company_name: 'Acme Inc',
  lead_source:  'Business Card',
  sender_name:  'Alex Kim',
} as LeadCreatedEmailProps;
