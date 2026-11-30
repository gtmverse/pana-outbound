import * as React from 'react';
import {
  Html, Head, Body, Container, Section,
  Img, Text, Link, Hr, Preview,
} from '@react-email/components';

import { BRAND } from './brand';
import { EmailFooter } from './EmailFooter';

export { BRAND };

// ─── Layout ──────────────────────────────────────────────────────────────────

interface BareboneLayoutProps {
  preview: string;
  children: React.ReactNode;
}

export function BareboneLayout({ preview, children }: BareboneLayoutProps) {
  return (
    <Html lang="en" dir="ltr">
      <Head />
      <Preview>{preview}</Preview>
      <Body style={{ backgroundColor: '#f5f5f5', fontFamily: '-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif', margin: 0 }}>
        <Container style={{ maxWidth: '560px', margin: '40px auto', padding: '0 16px' }}>

          {/* Logo: black wordmark (S3 pana-space.svg) */}
          <Section style={{ paddingBottom: '16px' }}>
            <Img
              src={BRAND.logoUrl}
              width="140"
              height="24"
              alt="pana space"
              style={{ display: 'block' }}
            />
          </Section>

          {/* Card */}
          <Section style={{ backgroundColor: '#ffffff', borderRadius: '6px', border: '1px solid #e8e8e8', padding: '32px 36px' }}>
            {children}
          </Section>

          <EmailFooter />

        </Container>
      </Body>
    </Html>
  );
}

// ─── Building blocks ─────────────────────────────────────────────────────────

export function BTitle({ children }: { children: React.ReactNode }) {
  return (
    <Text style={{ fontSize: '20px', fontWeight: '700', color: '#0a0a0a', margin: '0 0 12px', lineHeight: '1.3' }}>
      {children}
    </Text>
  );
}

export function BText({ children, muted }: { children: React.ReactNode; muted?: boolean }) {
  return (
    <Text style={{ fontSize: '14px', color: muted ? '#aaa' : '#525252', lineHeight: '1.75', margin: '0 0 14px' }}>
      {children}
    </Text>
  );
}

export function BButton({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Section style={{ margin: '20px 0' }}>
      <Link href={href} style={{ display: 'inline-block', backgroundColor: '#0a0a0a', color: '#ffffff', fontSize: '14px', fontWeight: '600', padding: '12px 24px', borderRadius: '5px', textDecoration: 'none' }}>
        {children}
      </Link>
    </Section>
  );
}

export function BUrlBox({ label, url }: { label: string; url: string }) {
  return (
    <Section style={{ backgroundColor: '#f5f5f5', borderRadius: '4px', padding: '8px 12px', margin: '0 0 14px' }}>
      <Text style={{ fontSize: '9px', fontWeight: '700', color: '#c0c0c0', textTransform: 'uppercase', letterSpacing: '0.5px', margin: '0 0 2px' }}>{label}</Text>
      <Link href={url} style={{ fontSize: '11px', color: '#888', wordBreak: 'break-all', textDecoration: 'none' }}>{url}</Link>
    </Section>
  );
}

export function BInfoBox({ children, variant = 'info' }: { children: React.ReactNode; variant?: 'info' | 'warning' | 'success' }) {
  const c = { info: { bg: '#fff7ed', border: '#f97316', text: '#7c3a00' }, warning: { bg: '#fef2f2', border: '#ef4444', text: '#7f1d1d' }, success: { bg: '#f0fdf4', border: '#22c55e', text: '#14532d' } }[variant];
  return (
    <Section style={{ backgroundColor: c.bg, borderLeft: `3px solid ${c.border}`, borderRadius: '0 5px 5px 0', padding: '11px 14px', margin: '14px 0' }}>
      <Text style={{ fontSize: '13px', color: c.text, lineHeight: '1.6', margin: 0 }}>{children}</Text>
    </Section>
  );
}

export function BDivider() {
  return <Hr style={{ borderTop: '1px solid #f0f0f0', margin: '16px 0' }} />;
}

export function BOtpBlock({ code }: { code: string }) {
  return (
    <Section style={{ border: '2px dashed #e5e5e5', borderRadius: '6px', padding: '18px', textAlign: 'center', margin: '16px 0' }}>
      <Text style={{ fontSize: '36px', fontWeight: '900', letterSpacing: '10px', color: '#0a0a0a', fontFamily: '"Courier New",monospace', margin: '0 0 4px' }}>{code}</Text>
      <Text style={{ fontSize: '10px', color: '#aaa', textTransform: 'uppercase', letterSpacing: '0.5px', margin: 0 }}>Expires in 10 minutes</Text>
    </Section>
  );
}

export function BDateBlock({ date }: { date: string }) {
  return (
    <Section style={{ border: '2px dashed #e5e5e5', borderRadius: '6px', padding: '16px', textAlign: 'center', margin: '16px 0' }}>
      <Text style={{ fontSize: '20px', fontWeight: '800', color: '#0a0a0a', margin: '0 0 4px' }}>{date}</Text>
      <Text style={{ fontSize: '10px', color: '#aaa', textTransform: 'uppercase', letterSpacing: '0.5px', margin: 0 }}>Deletion date (UTC)</Text>
    </Section>
  );
}
