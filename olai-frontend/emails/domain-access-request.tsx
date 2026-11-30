import * as React from 'react';
import { Row, Column, Section, Text, Link } from '@react-email/components';
import { StudioLayout, STitle, SText, SInfoBox, SUrlBox, SGhostButton, BRAND } from './components/StudioLayout';

interface DomainAccessRequestEmailProps {
  workspace_name?:  string;
  requester_name?:  string;
  requester_email?: string;
  approve_link?:    string;
  decline_link?:    string;
}

export default function DomainAccessRequestEmail({
  workspace_name  = 'Acme Events',
  requester_name  = 'Sam Rivera',
  requester_email = 'sam@acme.com',
  approve_link    = 'https://app.pana.space/access/approve?token=SAMPLE',
  decline_link    = 'https://app.pana.space/access/decline?token=SAMPLE',
}: DomainAccessRequestEmailProps) {
  const rows = [
    { label: 'Name',      value: requester_name  },
    { label: 'Email',     value: requester_email },
    { label: 'Workspace', value: workspace_name  },
  ];

  return (
    <StudioLayout preview={`${requester_name} has requested access to ${workspace_name} on Pana Space.`} eyebrow="Workspace">
      <STitle>Someone wants to join your workspace</STitle>
      <SText>
        A new user has requested access to{' '}
        <strong style={{ color: '#000' }}>{workspace_name}</strong> using their work email.
      </SText>

      <Section style={{ margin: '16px 0' }}>
        {rows.map(({ label, value }) => (
          <Row key={label} style={{ borderBottom: '1px solid #f5f5f5' }}>
            <Column style={{ width: '36%', padding: '8px 10px', fontSize: '10px', color: '#bbb', fontWeight: '700', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
              {label}
            </Column>
            <Column style={{ padding: '8px 10px', fontSize: '13px', color: '#000' }}>
              {value}
            </Column>
          </Row>
        ))}
      </Section>

      <SInfoBox variant="info">
        These links expire in <strong>72 hours</strong>. Approving will send the standard workspace invitation.
      </SInfoBox>

      <Section style={{ margin: '20px 0' }}>
        <Link href={approve_link} style={{ display: 'inline-block', backgroundColor: BRAND.primary, color: '#fff', fontSize: '14px', fontWeight: '700', padding: '12px 24px', borderRadius: '7px', textDecoration: 'none', marginRight: '10px' }}>
          ✓ Approve
        </Link>
        <SGhostButton href={decline_link}>✕ Decline</SGhostButton>
      </Section>

      <SUrlBox label="Approve Link" url={approve_link} />
      <SUrlBox label="Decline Link" url={decline_link} />
    </StudioLayout>
  );
}

DomainAccessRequestEmail.PreviewProps = {
  workspace_name:  'Acme Events',
  requester_name:  'Sam Rivera',
  requester_email: 'sam@acme.com',
  approve_link:    'https://app.pana.space/access/approve?token=SAMPLE',
  decline_link:    'https://app.pana.space/access/decline?token=SAMPLE',
} as DomainAccessRequestEmailProps;
