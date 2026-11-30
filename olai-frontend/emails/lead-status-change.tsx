import * as React from 'react';
import { Section, Text } from '@react-email/components';
import { StudioLayout, STitle, SText, SDivider } from './components/StudioLayout';

interface LeadStatusChangeEmailProps {
  lead_name?:    string;
  lead_status?:  string;
  company_name?: string;
}

export default function LeadStatusChangeEmail({
  lead_name    = 'Taylor',
  lead_status  = 'Qualified',
  company_name = 'Acme Inc',
}: LeadStatusChangeEmailProps) {
  return (
    <StudioLayout preview={`An update on your inquiry with ${company_name}.`} eyebrow="Leads">
      <STitle>An update on your inquiry</STitle>
      <SText>Hi {lead_name},</SText>
      <SText>
        We wanted to keep you updated on your enquiry with{' '}
        <strong style={{ color: '#000' }}>{company_name}</strong>.
      </SText>

      <Section style={{ backgroundColor: '#f9f9f9', borderLeft: '3px solid #f97316', borderRadius: '0 8px 8px 0', padding: '14px 16px', margin: '14px 0', textAlign: 'center' }}>
        <Text style={{ fontSize: '10px', color: '#bbb', textTransform: 'uppercase', letterSpacing: '0.5px', margin: '0 0 8px', fontWeight: '700' }}>Current status</Text>
        <span style={{ display: 'inline-block', backgroundColor: '#f0fdf4', color: '#15803d', fontSize: '13px', fontWeight: '700', padding: '4px 16px', borderRadius: '12px' }}>
          {lead_status}
        </span>
      </Section>

      <SText>We'll be in touch with next steps. Reply to this email if you have any questions.</SText>
      <SDivider />
      <SText muted>You're receiving this because you contacted {company_name}.</SText>
    </StudioLayout>
  );
}

LeadStatusChangeEmail.PreviewProps = {
  lead_name:    'Taylor',
  lead_status:  'Qualified',
  company_name: 'Acme Inc',
} as LeadStatusChangeEmailProps;
