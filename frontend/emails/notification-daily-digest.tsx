import * as React from 'react';
import { Row, Column, Section, Text } from '@react-email/components';
import { StudioLayout, STitle, SText, SPrimaryButton, SDivider } from './components/StudioLayout';

interface TaskRow {
  title?: string;
  status?: string;
  due_label?: string;
  url?: string;
}

interface NotificationDailyDigestEmailProps {
  recipient_name?: string;
  workspace_name?: string;
  overdue_tasks?: TaskRow[];
  due_today_tasks?: TaskRow[];
  dashboard_url?: string;
  settings_url?: string;
}

function TaskTable({
  heading,
  tasks,
}: {
  heading: string;
  tasks: TaskRow[];
}) {
  if (!tasks?.length) return null;

  return (
    <Section style={{ margin: '20px 0 0' }}>
      <Text
        style={{
          margin: '0 0 8px',
          fontSize: '11px',
          fontWeight: 700,
          letterSpacing: '0.06em',
          textTransform: 'uppercase',
          color: '#666',
        }}
      >
        {heading}
      </Text>
      {tasks.map((task, index) => (
        <Row key={`${task.title}-${index}`} style={{ borderBottom: '1px solid #f5f5f5' }}>
          <Column style={{ padding: '8px 0', fontSize: '13px', color: '#000', fontWeight: 600 }}>
            {task.title}
          </Column>
          <Column
            style={{
              width: '28%',
              padding: '8px 0',
              fontSize: '11px',
              color: '#888',
              textAlign: 'right',
            }}
          >
            {task.due_label}
          </Column>
        </Row>
      ))}
    </Section>
  );
}

export default function NotificationDailyDigestEmail({
  recipient_name = 'there',
  workspace_name = 'Your workspace',
  overdue_tasks = [],
  due_today_tasks = [],
  dashboard_url = 'https://events.pana.space',
  settings_url = 'https://events.pana.space/settings/notifications',
}: NotificationDailyDigestEmailProps) {
  const overdueCount = overdue_tasks?.length ?? 0;
  const dueTodayCount = due_today_tasks?.length ?? 0;

  return (
    <StudioLayout
      preview={`Daily digest: ${overdueCount} overdue, ${dueTodayCount} due today — ${workspace_name}`}
      eyebrow="Daily digest"
    >
      <STitle>Your task digest</STitle>
      <SText>
        Good morning {recipient_name}. Here is your task summary for{' '}
        <strong style={{ color: '#000' }}>{workspace_name}</strong>.
      </SText>

      <Section style={{ margin: '16px 0 0' }}>
        <Row>
          <Column style={{ width: '50%', paddingRight: '8px' }}>
            <Text
              style={{
                margin: 0,
                padding: '12px',
                borderRadius: '8px',
                backgroundColor: '#fef2f2',
                color: '#991b1b',
                fontSize: '22px',
                fontWeight: 800,
                textAlign: 'center',
              }}
            >
              {overdueCount}
              <span style={{ display: 'block', fontSize: '11px', fontWeight: 700, marginTop: '4px' }}>
                Overdue
              </span>
            </Text>
          </Column>
          <Column style={{ width: '50%', paddingLeft: '8px' }}>
            <Text
              style={{
                margin: 0,
                padding: '12px',
                borderRadius: '8px',
                backgroundColor: '#fff7ed',
                color: '#c2410c',
                fontSize: '22px',
                fontWeight: 800,
                textAlign: 'center',
              }}
            >
              {dueTodayCount}
              <span style={{ display: 'block', fontSize: '11px', fontWeight: 700, marginTop: '4px' }}>
                Due today
              </span>
            </Text>
          </Column>
        </Row>
      </Section>

      <TaskTable heading="Overdue tasks" tasks={overdue_tasks} />
      <TaskTable heading="Due today" tasks={due_today_tasks} />

      <SPrimaryButton href={dashboard_url}>Open dashboard →</SPrimaryButton>
      <SDivider />
      <Text style={{ fontSize: '11px', color: '#bbb', margin: 0, lineHeight: '1.7' }}>
        You received this because daily digest is enabled for {workspace_name}.{' '}
        <a href={settings_url} style={{ color: '#c2410c' }}>
          Manage notification preferences
        </a>
        .
      </Text>
    </StudioLayout>
  );
}

NotificationDailyDigestEmail.PreviewProps = {
  recipient_name: 'Alex',
  workspace_name: 'Acme Inc.',
  overdue_tasks: [{ title: 'Send proposal to Horizon Labs', due_label: 'Jun 10, 2026' }],
  due_today_tasks: [{ title: 'Follow up with Taylor Johnson', due_label: 'Jun 18, 2026' }],
} as NotificationDailyDigestEmailProps;
