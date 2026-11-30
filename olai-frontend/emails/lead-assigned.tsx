import * as React from 'react';
import { StudioLayout, STitle, SText, SDivider } from './components/StudioLayout';

interface LeadAssignedEmailProps {
  lead_name?:    string;
  company_name?: string;
  assigned_to?:  string;
}

export default function LeadAssignedEmail({
  lead_name    = 'Taylor',
  company_name = 'Acme Inc',
  assigned_to  = 'Jordan Lee',
}: LeadAssignedEmailProps) {
  return (
    <StudioLayout preview={`Your inquiry has been received — ${company_name} will be in touch.`} eyebrow="Leads">
      <STitle>We're on it, {lead_name}</STitle>
      <SText>Hi {lead_name},</SText>
      <SText>
        Your inquiry has been received by{' '}
        <strong style={{ color: '#000' }}>{company_name}</strong>.{' '}
        <strong style={{ color: '#000' }}>{assigned_to}</strong> will be your point of contact
        and will reach out to you shortly.
      </SText>
      <SDivider />
      <SText muted>
        You're receiving this because you contacted {company_name}. Reply to this email for further assistance.
      </SText>
    </StudioLayout>
  );
}

LeadAssignedEmail.PreviewProps = {
  lead_name:    'Taylor',
  company_name: 'Acme Inc',
  assigned_to:  'Jordan Lee',
} as LeadAssignedEmailProps;
