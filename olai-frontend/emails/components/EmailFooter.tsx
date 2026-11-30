import * as React from 'react';
import { Section, Text, Link } from '@react-email/components';

import { BRAND } from './brand';

interface EmailFooterProps {
  linkColor?: string;
}

export function EmailFooter({ linkColor = '#999' }: EmailFooterProps) {
  const year = new Date().getFullYear();

  return (
    <Section style={{ padding: '20px 4px 40px', textAlign: 'center' }}>
      <Text
        style={{
          fontSize: '11px',
          color: '#b0b0b0',
          lineHeight: '1.9',
          margin: 0,
          textAlign: 'center',
        }}
      >
        © {year} {BRAND.companyLegalName} All rights reserved.
        <br />
        Pana Space ·{' '}
        <Link href={BRAND.privacyUrl} style={{ color: linkColor, textDecoration: 'none' }}>
          Privacy
        </Link>
        {' · '}
        <Link href={BRAND.termsUrl} style={{ color: linkColor, textDecoration: 'none' }}>
          Terms
        </Link>
        <br />
        {BRAND.address}
        <br />
        <Link
          href={`mailto:${BRAND.supportEmail}`}
          style={{ color: linkColor, textDecoration: 'none' }}
        >
          {BRAND.supportEmail}
        </Link>
      </Text>
    </Section>
  );
}
