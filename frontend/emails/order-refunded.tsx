import * as React from 'react';
import { StudioLayout, STitle, SText, SPrimaryButton, SInfoBox } from './components/StudioLayout';

interface OrderRefundedEmailProps {
  buyer_name?:   string;
  event_name?:   string;
  order_number?: string;
  amount?:       string;
  full?:         boolean;
  reason?:       string;
  order_link?:   string;
}

export default function OrderRefundedEmail({
  buyer_name   = 'Asha',
  event_name   = 'Product Summit 2026',
  order_number = 'ORD-7K2M9Q',
  amount       = 'USD 49.00',
  full         = true,
  reason       = '',
  order_link   = 'https://share.pana.space/orders/ORD-7K2M9Q',
}: OrderRefundedEmailProps) {
  return (
    <StudioLayout preview={`We've refunded ${amount} for ${event_name}`} eyebrow="Tickets">
      <STitle>You&apos;ve been refunded {amount}</STitle>
      <SText>
        Hi {buyer_name}, we&apos;ve refunded {amount} for order {order_number} ({event_name}).{' '}
        {full
          ? 'The tickets on this order are cancelled.'
          : 'The rest of your order is unchanged.'}{' '}
        Refunds usually reach your account in 5–10 business days.
      </SText>
      {reason ? <SInfoBox variant="info">{reason}</SInfoBox> : null}
      <SPrimaryButton href={order_link}>View your order →</SPrimaryButton>
    </StudioLayout>
  );
}

OrderRefundedEmail.PreviewProps = {
  buyer_name: 'Asha',
  event_name: 'Product Summit 2026',
  order_number: 'ORD-7K2M9Q',
  amount: 'USD 49.00',
  full: true,
  reason: '',
  order_link: 'https://share.pana.space/orders/ORD-7K2M9Q',
} as OrderRefundedEmailProps;
