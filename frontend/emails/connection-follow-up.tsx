import * as React from 'react';
import { Text } from '@react-email/components';
import { StudioLayout, STitle, SText, SPrimaryButton, SUrlBox, SDivider } from './components/StudioLayout';

interface ConnectionFollowUpEmailProps {
  lead_first_name?: string;
  member_name?:     string;
  card_url?:        string;
  company_name?:    string;
}

export default function ConnectionFollowUpEmail({
  lead_first_name = 'Taylor',
  member_name     = 'Alex Kim',
  card_url        = 'https://card.pana.space/alex-kim',
  company_name    = 'Acme Inc',
}: ConnectionFollowUpEmailProps) {
  return (
    <StudioLayout preview={`Great connecting with you, ${lead_first_name} — view ${member_name}'s card.`} eyebrow="Connection">
      <STitle>Great connecting with you, {lead_first_name}</STitle>
      <SText>Hi {lead_first_name},</SText>
      <SText>
        It was great connecting with you. View{' '}
        <strong style={{ color: '#000' }}>{member_name}</strong>'s card below — and reply to
        this email to keep the conversation going.
      </SText>
      <SPrimaryButton href={card_url}>View {member_name}'s card →</SPrimaryButton>
      <SUrlBox label="Card URL" url={card_url} />
      <SDivider />
      <Text style={{ fontSize: '12px', color: '#bbb', margin: 0, lineHeight: '1.7' }}>
        Sent on behalf of {member_name} · {company_name} · via Pana Space.
        Reply to reach {member_name} directly.
      </Text>
    </StudioLayout>
  );
}

ConnectionFollowUpEmail.PreviewProps = {
  lead_first_name: 'Taylor',
  member_name:     'Alex Kim',
  card_url:        'https://card.pana.space/alex-kim',
  company_name:    'Acme Inc',
} as ConnectionFollowUpEmailProps;
