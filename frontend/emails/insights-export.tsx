import * as React from 'react';
import { Row, Column, Section } from '@react-email/components';
import { BareboneLayout, BTitle, BText, BInfoBox } from './components/BareboneLayout';

interface InsightsExportEmailProps {
  workspace_name?: string;
  start_date?:     string;
  end_date?:       string;
}

export default function InsightsExportEmail({
  workspace_name = 'Acme Events',
  start_date     = '1 Jan 2026',
  end_date       = '30 Jun 2026',
}: InsightsExportEmailProps) {
  const rows = [
    { label: 'Workspace', value: workspace_name },
    { label: 'From',      value: start_date     },
    { label: 'To',        value: end_date        },
  ];

  return (
    <BareboneLayout preview={`Your Insights export for ${workspace_name} is ready — attached to this email.`}>
      <BTitle>Your Insights export is ready</BTitle>
      <BInfoBox variant="success">📎 Your CSV export is attached to this email.</BInfoBox>
      <BText>
        Your Insights report for <strong style={{ color: '#0a0a0a' }}>{workspace_name}</strong> has
        been exported for the following date range:
      </BText>
      <Section style={{ margin: '16px 0' }}>
        {rows.map(({ label, value }) => (
          <Row key={label} style={{ borderBottom: '1px solid #f0f0f0' }}>
            <Column style={{ width: '36%', padding: '8px 10px', fontSize: '10px', color: '#b0b0b0', fontWeight: '700', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
              {label}
            </Column>
            <Column style={{ padding: '8px 10px', fontSize: '13px', color: '#0a0a0a' }}>
              {value}
            </Column>
          </Row>
        ))}
      </Section>
      <BText>
        Open the attached CSV in your preferred spreadsheet tool to view and analyse your data.
      </BText>
    </BareboneLayout>
  );
}

InsightsExportEmail.PreviewProps = {
  workspace_name: 'Acme Events',
  start_date:     '1 Jan 2026',
  end_date:       '30 Jun 2026',
} as InsightsExportEmailProps;
