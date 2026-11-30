import * as React from 'react';
import { Text } from '@react-email/components';
import { BareboneLayout, BDivider } from './components/BareboneLayout';

interface ConnectionFollowUpCustomEmailProps {
  body_plain?: string;
  member_name?: string;
  company_name?: string;
}

function paragraphs(body: string): string[] {
  return body
    .split(/\n\n+/)
    .map((p) => p.trim())
    .filter(Boolean);
}

export default function ConnectionFollowUpCustomEmail({
  body_plain = 'Hi Taylor,\n\nGreat connecting with you.',
  member_name = 'Alex Kim',
  company_name = 'Acme Inc',
}: ConnectionFollowUpCustomEmailProps) {
  const preview = body_plain.split('\n')[0]?.slice(0, 90) || 'Connection follow-up';
  const blocks = paragraphs(body_plain);

  return (
    <BareboneLayout preview={preview}>
      {blocks.map((block, i) => (
        <Text
          key={i}
          style={{
            fontSize: '15px',
            color: '#374151',
            lineHeight: '1.7',
            margin: '0 0 16px',
            whiteSpace: 'pre-wrap',
          }}
        >
          {block}
        </Text>
      ))}
      <BDivider />
      <Text style={{ fontSize: '12px', color: '#9ca3af', margin: 0, lineHeight: '1.7' }}>
        Sent on behalf of {member_name}
        {company_name ? ` · ${company_name}` : ''} · via Pana Space. Reply to reach {member_name}{' '}
        directly.
      </Text>
    </BareboneLayout>
  );
}

ConnectionFollowUpCustomEmail.PreviewProps = {
  body_plain:
    'Hi Taylor,\n\nYou just connected with Alex. Reply to this email to continue the conversation.\n\nView their card: https://card.pana.space/alex',
  member_name: 'Alex Kim',
  company_name: 'Acme Inc',
} as ConnectionFollowUpCustomEmailProps;
