import * as React from 'react';
import { Section, Text } from '@react-email/components';
import { StudioLayout, STitle, SText, SPrimaryButton, SDivider } from './components/StudioLayout';

interface NotificationAlertEmailProps {
  recipient_name?: string;
  workspace_name?: string;
  category_label?: string;
  title?: string;
  description?: string;
  actor_name?: string;
  action_url?: string;
  settings_url?: string;
  group_count?: number;
}

export default function NotificationAlertEmail({
  recipient_name = 'there',
  workspace_name = 'Your workspace',
  category_label = 'Notification',
  title = 'Something needs your attention',
  description = '',
  actor_name = '',
  action_url = 'https://events.pana.space',
  settings_url = 'https://events.pana.space/settings/notifications',
  group_count = 1,
}: NotificationAlertEmailProps) {
  const preview =
    group_count > 1
      ? `${title} (${group_count} updates) — ${workspace_name}`
      : `${title} — ${workspace_name}`;

  return (
    <StudioLayout preview={preview} eyebrow={category_label}>
      <STitle>{title}</STitle>
      <SText>
        Hi {recipient_name}, you have a new update in{' '}
        <strong style={{ color: '#000' }}>{workspace_name}</strong>.
      </SText>
      {actor_name ? (
        <SText muted>
          From <strong style={{ color: '#000' }}>{actor_name}</strong>
        </SText>
      ) : null}
      {description ? <SText>{description}</SText> : null}
      {group_count > 1 ? (
        <Section style={{ margin: '12px 0 0' }}>
          <Text
            style={{
              display: 'inline-block',
              margin: 0,
              padding: '4px 10px',
              borderRadius: '999px',
              backgroundColor: '#fff7ed',
              color: '#c2410c',
              fontSize: '12px',
              fontWeight: 700,
            }}
          >
            {group_count} related updates
          </Text>
        </Section>
      ) : null}
      <SPrimaryButton href={action_url}>View in thalir →</SPrimaryButton>
      <SDivider />
      <Text style={{ fontSize: '11px', color: '#bbb', margin: 0, lineHeight: '1.7' }}>
        You received this because email notifications are enabled for {category_label.toLowerCase()}{' '}
        in {workspace_name}.{' '}
        <a href={settings_url} style={{ color: '#c2410c' }}>
          Manage notification preferences
        </a>
        .
      </Text>
    </StudioLayout>
  );
}

NotificationAlertEmail.PreviewProps = {
  recipient_name: 'Alex',
  workspace_name: 'Acme Events',
  category_label: 'Leads',
  title: 'New lead captured: Taylor Johnson',
  description: 'A new lead was added to your workspace.',
  actor_name: 'Jordan Lee',
} as NotificationAlertEmailProps;
