import * as React from 'react';
import { Row, Column, Section, Text } from '@react-email/components';
import { StudioLayout, STitle, SText, SPrimaryButton, SDivider } from './components/StudioLayout';

interface LeadCreatedInternalEmailProps {
  workspace_name?:   string;
  lead_name?:        string;
  lead_email?:       string;
  lead_phone?:       string;
  lead_company?:     string;
  lead_source?:      string;
  event_name?:       string;
  team_member_name?: string;
  assigned_to_name?: string;
  lead_url?:         string;
}

export default function LeadCreatedInternalEmail({
  workspace_name   = 'Acme Events',
  lead_name        = 'Taylor Johnson',
  lead_email       = 'taylor@example.com',
  lead_phone       = '+44 7700 900123',
  lead_company     = 'Horizon Labs',
  lead_source      = 'Business Card',
  event_name       = 'SaaStr Annual 2026',
  team_member_name = 'Alex Kim',
  assigned_to_name = 'Jordan Lee',
  lead_url         = 'https://app.pana.space/leads/123',
}: LeadCreatedInternalEmailProps) {
  const rows = [
    { label: 'Name',        value: lead_name,        chip: false },
    { label: 'Email',       value: lead_email,        chip: false },
    { label: 'Phone',       value: lead_phone,        chip: false },
    { label: 'Company',     value: lead_company,      chip: false },
    { label: 'Source',      value: lead_source,       chip: true  },
    { label: 'Event',       value: event_name,        chip: false },
    { label: 'Captured by', value: team_member_name,  chip: false },
    { label: 'Assigned to', value: assigned_to_name,  chip: false },
  ];

  return (
    <StudioLayout preview={`New lead captured: ${lead_name} (${lead_company}) — ${workspace_name}`} eyebrow="Leads">
      <STitle>New lead captured 🎯</STitle>
      <SText>
        A new lead has been added to <strong style={{ color: '#000' }}>{workspace_name}</strong>.
      </SText>

      <Section style={{ margin: '16px 0' }}>
        {rows.map(({ label, value, chip }) => (
          <Row key={label} style={{ borderBottom: '1px solid #f5f5f5' }}>
            <Column style={{ width: '36%', padding: '8px 10px', fontSize: '10px', color: '#bbb', fontWeight: '700', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
              {label}
            </Column>
            <Column style={{ padding: '8px 10px', fontSize: '13px', color: '#000' }}>
              {chip
                ? <span style={{ display: 'inline-block', backgroundColor: '#fff7ed', color: '#c2410c', fontSize: '11px', fontWeight: '700', padding: '2px 8px', borderRadius: '12px' }}>{value}</span>
                : value}
            </Column>
          </Row>
        ))}
      </Section>

      <SPrimaryButton href={lead_url}>Open lead in dashboard →</SPrimaryButton>
      <SDivider />
      <Text style={{ fontSize: '11px', color: '#bbb', margin: 0, lineHeight: '1.7' }}>
        You received this because you're an admin, owner, capturer, or assignee in {workspace_name}.
        Manage notification preferences in Settings.
      </Text>
    </StudioLayout>
  );
}

LeadCreatedInternalEmail.PreviewProps = {
  workspace_name: 'Acme Events',
  lead_name:      'Taylor Johnson',
} as LeadCreatedInternalEmailProps;
