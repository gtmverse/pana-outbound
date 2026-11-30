import * as React from 'react';
import { Link, Section, Text } from '@react-email/components';
import { StudioLayout, SText, SDivider } from './components/StudioLayout';

interface DetailRow {
  label: string;
  value: string;
}

/**
 * Lead assignment and follow-up notifications to a sales rep (assigned to you,
 * follow-up scheduled, follow-up reminders). The backend builds the copy; this
 * template lays it out:
 *
 *   Hi <name>, · intro · Details: · paragraphs · buttons · closing · sign-off
 *
 * `**text**` in the intro and paragraphs renders bold.
 */
interface LeadNotificationEmailProps {
  recipient_name?: string;
  workspace_name?: string;
  preview?: string;
  intro?: string;
  details?: DetailRow[];
  paragraphs?: string[];
  primary_label?: string;
  primary_url?: string;
  secondary_label?: string;
  secondary_url?: string;
  closing?: string;
  sign_off?: string;
  settings_url?: string;
}

function withBold(text: string): React.ReactNode {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.length > 4 && part.startsWith('**') && part.endsWith('**') ? (
      <strong key={i} style={{ color: '#000' }}>
        {part.slice(2, -2)}
      </strong>
    ) : (
      <React.Fragment key={i}>{part}</React.Fragment>
    ),
  );
}

const buttonBase: React.CSSProperties = {
  display: 'inline-block',
  fontSize: '14px',
  fontWeight: 700,
  padding: '12px 22px',
  borderRadius: '7px',
  textDecoration: 'none',
  margin: '0 8px 8px 0',
};

export default function LeadNotificationEmail({
  recipient_name = 'there',
  workspace_name = 'Your workspace',
  preview,
  intro = '',
  details = [],
  paragraphs = [],
  primary_label = 'View lead',
  primary_url = 'https://events.pana.space',
  secondary_label = '',
  secondary_url = '',
  closing = '',
  sign_off = 'Team Pana Outbound',
  settings_url = 'https://events.pana.space/settings/notifications',
}: LeadNotificationEmailProps) {
  const rows = (Array.isArray(details) ? details : []).filter(
    (row) => row && row.label && row.value,
  );
  const extra = (Array.isArray(paragraphs) ? paragraphs : []).filter(Boolean);

  return (
    <StudioLayout preview={preview || intro || workspace_name} eyebrow="Leads">
      <SText>Hi {recipient_name},</SText>
      {intro ? <SText>{withBold(intro)}</SText> : null}

      {rows.length ? (
        <Text style={{ fontSize: '14px', color: '#525252', lineHeight: '1.75', margin: '0 0 14px' }}>
          <strong style={{ color: '#000' }}>Details:</strong>
          {rows.map(({ label, value }) => (
            <React.Fragment key={label}>
              <br />
              {label}: {value}
            </React.Fragment>
          ))}
        </Text>
      ) : null}

      {extra.map((text, i) => (
        <SText key={i}>{withBold(text)}</SText>
      ))}

      <Section style={{ margin: '20px 0 12px' }}>
        <Link href={primary_url} style={{ ...buttonBase, backgroundColor: '#f97316', color: '#ffffff' }}>
          {primary_label} →
        </Link>
        {secondary_label && secondary_url ? (
          <Link
            href={secondary_url}
            style={{ ...buttonBase, color: '#c2410c', border: '2px solid #fed7aa', padding: '10px 20px' }}
          >
            {secondary_label} →
          </Link>
        ) : null}
      </Section>

      {closing ? <SText>{closing}</SText> : null}
      <SText>
        Best regards,
        <br />
        <strong style={{ color: '#000' }}>{sign_off}</strong>
      </SText>

      <SDivider />
      <Text style={{ fontSize: '11px', color: '#bbb', margin: 0, lineHeight: '1.7' }}>
        <a href={settings_url} style={{ color: '#c2410c' }}>
          Manage notification preferences
        </a>
      </Text>
    </StudioLayout>
  );
}

LeadNotificationEmail.PreviewProps = {
  recipient_name: 'Priya',
  workspace_name: 'Acme Events',
  intro: 'You’ve been assigned a new lead in your workspace Acme Events on Pana Outbound.',
  details: [
    { label: 'Lead Name', value: 'Taylor Johnson' },
    { label: 'Event', value: 'SaaStr Annual 2026' },
    { label: 'Assigned by', value: 'Jordan Lee' },
  ],
  paragraphs: [
    'Want to make sure you follow up with Taylor Johnson on time?',
    'You can set follow-up reminders on Pana Outbound for you or your teammates, and get timely alerts whenever the next conversation is due.',
  ],
  primary_label: 'View lead',
  primary_url: 'https://events.pana.space/events/ws/leads/taylor-johnson',
  secondary_label: 'Set a follow-up reminder',
  secondary_url: 'https://events.pana.space/events/ws/leads/taylor-johnson?focus=follow-up',
  sign_off: 'Team Pana Outbound',
} as LeadNotificationEmailProps;
