import * as React from 'react';
import { Text } from '@react-email/components';
import { BareboneLayout, BTitle, BText, BInfoBox, BDivider } from './components/BareboneLayout';

interface FormAutoReplyEmailProps {
  form_name?: string;
  message?: string;
}

export default function FormAutoReplyEmail({
  form_name = 'Event Registration Form',
  message,
}: FormAutoReplyEmailProps) {
  const body =
    message?.trim() ||
    `Thank you for submitting ${form_name}. We've received your response and will be in touch soon.`;

  return (
    <BareboneLayout preview={`We've received your submission for ${form_name}.`}>
      <BTitle>Thanks for your submission</BTitle>
      <BInfoBox variant="success">✓ Your submission has been received.</BInfoBox>
      <Text style={{ fontSize: '14px', color: '#525252', lineHeight: '1.75', margin: '0 0 14px', whiteSpace: 'pre-wrap' }}>
        {body}
      </Text>
      <BDivider />
      <BText muted>
        This is an automated confirmation. Reply to this email if you have any questions.
      </BText>
    </BareboneLayout>
  );
}

FormAutoReplyEmail.PreviewProps = {
  form_name: 'Event Registration Form',
} as FormAutoReplyEmailProps;
