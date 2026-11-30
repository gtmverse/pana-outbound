import * as React from 'react';
import { Section, Text, Link } from '@react-email/components';
import { BareboneLayout, BTitle, BText, BRAND } from './components/BareboneLayout';

interface DomainAccessDeclinedEmailProps {
  workspace_name?: string;
}

export default function DomainAccessDeclinedEmail({
  workspace_name = 'Acme Events',
}: DomainAccessDeclinedEmailProps) {
  return (
    <BareboneLayout preview={`Your access request to ${workspace_name} wasn't approved.`}>
      <BTitle>Your access request wasn't approved</BTitle>
      <BText>
        Your request to join <strong style={{ color: '#0a0a0a' }}>{workspace_name}</strong> on
        Pana Space wasn't approved at this time.
      </BText>
      <Section style={{ backgroundColor: '#f5f5f5', borderRadius: '5px', padding: '14px 16px', margin: '14px 0' }}>
        <Text style={{ fontSize: '13px', color: '#555', lineHeight: '1.9', margin: 0 }}>
          A few things you can try:<br />
          • Sign up with a personal email address instead<br />
          • Ask the workspace admin to send you a direct invitation<br />
          • Contact{' '}
          <Link href={`mailto:${BRAND.supportEmail}`} style={{ color: '#888' }}>{BRAND.supportEmail}</Link>
          {' '}if you think this is a mistake
        </Text>
      </Section>
    </BareboneLayout>
  );
}

DomainAccessDeclinedEmail.PreviewProps = {
  workspace_name: 'Acme Events',
} as DomainAccessDeclinedEmailProps;
