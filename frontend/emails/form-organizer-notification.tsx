import * as React from 'react';
import { Row, Column, Section } from '@react-email/components';
import { BareboneLayout, BTitle, BText } from './components/BareboneLayout';

interface FormField { label: string; value: string; }

interface FormOrganizerNotificationEmailProps {
  form_name?:         string;
  submission_fields?: FormField[];
}

export default function FormOrganizerNotificationEmail({
  form_name = 'Event Registration Form',
  submission_fields = [
    { label: 'Full name',  value: 'Taylor Johnson'   },
    { label: 'Email',      value: 'taylor@example.com' },
    { label: 'Company',    value: 'Horizon Labs'      },
    { label: 'Role',       value: 'Head of Marketing' },
    { label: 'Dietary',    value: 'Vegetarian'        },
  ],
}: FormOrganizerNotificationEmailProps) {
  return (
    <BareboneLayout preview={`New submission received for ${form_name}.`}>
      <BTitle>New form submission</BTitle>
      <BText>
        Someone has submitted your form <strong style={{ color: '#0a0a0a' }}>{form_name}</strong>.
        Here's what they submitted:
      </BText>
      <Section style={{ margin: '16px 0' }}>
        {submission_fields.map(({ label, value }) => (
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
    </BareboneLayout>
  );
}

FormOrganizerNotificationEmail.PreviewProps = {
  form_name: 'Event Registration Form',
} as FormOrganizerNotificationEmailProps;
