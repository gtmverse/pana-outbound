import * as React from 'react';
import {
  Html, Head, Body, Container, Section,
  Img, Text, Link, Hr, Preview,
} from '@react-email/components';

import { BRAND } from './brand';
import { EmailFooter } from './EmailFooter';

export { BRAND };

// ─── Layout ──────────────────────────────────────────────────────────────────

interface StudioLayoutProps {
  preview:  string;
  eyebrow:  string;
  danger?:  boolean;
  logoSrc?: string;
  logoAlt?: string;
  logoWidth?: number;
  logoHeight?: number;
  children: React.ReactNode;
}

export function StudioLayout({
  preview,
  eyebrow,
  danger = false,
  logoSrc = BRAND.logoWhiteUrl,
  logoAlt = 'Pana Space',
  logoWidth = 140,
  logoHeight = 24,
  children,
}: StudioLayoutProps) {
  const stripeColor = danger ? '#ef4444' : BRAND.primary;

  return (
    <Html lang="en" dir="ltr">
      <Head />
      <Preview>{preview}</Preview>
      <Body style={{ backgroundColor: '#f5f5f5', fontFamily: '-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif', margin: 0 }}>
        <Container style={{ maxWidth: '560px', margin: '40px auto', padding: '0 16px' }}>

          {/* Card */}
          <Section style={{ backgroundColor: '#ffffff', borderRadius: '6px', border: '1px solid #e8e8e8', overflow: 'hidden' }}>

            {/* Orange (or red) top stripe */}
            <Section style={{ backgroundColor: stripeColor, height: '4px', lineHeight: '4px', fontSize: '1px' }}>
              <Text style={{ margin: 0, lineHeight: '4px', fontSize: '1px' }}>&nbsp;</Text>
            </Section>

            {/* Header: white wordmark on dark band */}
            <Section style={{ backgroundColor: BRAND.dark, padding: '16px 32px' }}>
              <Img
                src={logoSrc}
                width={String(logoWidth)}
                height={String(logoHeight)}
                alt={logoAlt}
                style={{ display: 'block', border: 0, outline: 'none' }}
              />
            </Section>

            {/* Body */}
            <Section style={{ padding: '24px 32px 28px' }}>
              {/* Eyebrow */}
              <Text style={{ fontSize: '10px', fontWeight: '700', color: danger ? '#ef4444' : BRAND.primary, letterSpacing: '1.5px', textTransform: 'uppercase', margin: '0 0 8px' }}>
                {eyebrow}
              </Text>
              {children}
            </Section>

          </Section>

          <EmailFooter linkColor={BRAND.primary} />

        </Container>
      </Body>
    </Html>
  );
}

// ─── Building blocks ─────────────────────────────────────────────────────────

export function STitle({ children }: { children: React.ReactNode }) {
  return (
    <Text style={{ fontSize: '22px', fontWeight: '800', color: '#000', margin: '0 0 12px', lineHeight: '1.25', letterSpacing: '-0.4px' }}>
      {children}
    </Text>
  );
}

export function SText({ children, muted }: { children: React.ReactNode; muted?: boolean }) {
  return (
    <Text style={{ fontSize: '14px', color: muted ? '#aaa' : '#525252', lineHeight: '1.75', margin: '0 0 14px' }}>
      {children}
    </Text>
  );
}

export function SPrimaryButton({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Section style={{ margin: '20px 0' }}>
      <Link href={href} style={{ display: 'inline-block', backgroundColor: '#f97316', color: '#ffffff', fontSize: '14px', fontWeight: '700', padding: '13px 26px', borderRadius: '7px', textDecoration: 'none', letterSpacing: '-0.2px' }}>
        {children}
      </Link>
    </Section>
  );
}

export function SDarkButton({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Section style={{ margin: '20px 0' }}>
      <Link href={href} style={{ display: 'inline-block', backgroundColor: '#0a0a0a', color: '#ffffff', fontSize: '14px', fontWeight: '700', padding: '13px 26px', borderRadius: '7px', textDecoration: 'none', letterSpacing: '-0.2px' }}>
        {children}
      </Link>
    </Section>
  );
}

export function SGhostButton({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} style={{ display: 'inline-block', backgroundColor: 'transparent', color: '#666', fontSize: '14px', fontWeight: '600', padding: '11px 22px', borderRadius: '7px', textDecoration: 'none', border: '2px solid #e5e5e5' }}>
      {children}
    </Link>
  );
}

export function SUrlBox({ label, url }: { label: string; url: string }) {
  return (
    <Section style={{ backgroundColor: '#f9f9f9', borderRadius: '4px', padding: '8px 12px', margin: '0 0 14px' }}>
      <Text style={{ fontSize: '9px', fontWeight: '700', color: '#ccc', textTransform: 'uppercase', letterSpacing: '0.5px', margin: '0 0 2px' }}>{label}</Text>
      <Link href={url} style={{ fontSize: '11px', color: '#bbb', wordBreak: 'break-all', textDecoration: 'none' }}>{url}</Link>
    </Section>
  );
}

export function SInfoBox({ children, variant = 'info' }: { children: React.ReactNode; variant?: 'info' | 'warning' | 'success' }) {
  const c = { info: { bg: '#fff7ed', border: '#f97316', text: '#7c3a00' }, warning: { bg: '#fef2f2', border: '#ef4444', text: '#7f1d1d' }, success: { bg: '#f0fdf4', border: '#22c55e', text: '#14532d' } }[variant];
  return (
    <Section style={{ backgroundColor: c.bg, borderLeft: `3px solid ${c.border}`, borderRadius: '0 6px 6px 0', padding: '12px 14px', margin: '14px 0' }}>
      <Text style={{ fontSize: '13px', color: c.text, lineHeight: '1.6', margin: 0 }}>{children}</Text>
    </Section>
  );
}

export function SDivider() {
  return <Hr style={{ borderTop: '2px solid #f5f5f5', margin: '16px 0' }} />;
}

export function SOtpBlock({ code }: { code: string }) {
  return (
    <Section style={{ border: '2px dashed #e5e5e5', borderRadius: '8px', padding: '18px', textAlign: 'center', margin: '16px 0' }}>
      <Text style={{ fontSize: '38px', fontWeight: '900', letterSpacing: '12px', color: '#000', fontFamily: '"Courier New",monospace', margin: '0 0 4px' }}>{code}</Text>
      <Text style={{ fontSize: '10px', color: '#aaa', textTransform: 'uppercase', letterSpacing: '0.5px', margin: 0 }}>Expires in 10 minutes</Text>
    </Section>
  );
}

export function SDateBlock({ date }: { date: string }) {
  return (
    <Section style={{ border: '2px dashed #e5e5e5', borderRadius: '8px', padding: '16px', textAlign: 'center', margin: '16px 0' }}>
      <Text style={{ fontSize: '22px', fontWeight: '800', color: '#000', margin: '0 0 4px', letterSpacing: '-0.3px' }}>{date}</Text>
      <Text style={{ fontSize: '10px', color: '#aaa', textTransform: 'uppercase', letterSpacing: '0.5px', margin: 0 }}>Deletion date (UTC)</Text>
    </Section>
  );
}

export function SWsCard({ name, role, email }: { name: string; role?: string; email?: string }) {
  return (
    <Section style={{ backgroundColor: '#f9f9f9', borderLeft: '3px solid #f97316', borderRadius: '0 8px 8px 0', padding: '12px 16px', margin: '14px 0' }}>
      <Text style={{ fontSize: '14px', fontWeight: '700', color: '#000', margin: '0 0 2px' }}>
        {name}{role && <span style={{ display: 'inline-block', background: '#ede9fe', color: '#6d28d9', fontSize: '10px', fontWeight: '700', padding: '1px 8px', borderRadius: '10px', marginLeft: '8px' }}>{role}</span>}
      </Text>
      {email && <Text style={{ fontSize: '12px', color: '#aaa', margin: 0 }}>{email}</Text>}
    </Section>
  );
}
