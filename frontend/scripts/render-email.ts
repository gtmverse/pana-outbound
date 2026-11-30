/**
 * Render a platform email template to HTML + plain text.
 * Usage: tsx scripts/render-email.ts <template_id> '<json props>'
 * Output: JSON { html, text, subject } on stdout; errors on stderr + exit 1
 */
import React from 'react';
import { render } from '@react-email/render';

import { EMAIL_REGISTRY, type EmailTemplateId } from '../emails/registry';

async function main(): Promise<void> {
  const templateId = process.argv[2] as EmailTemplateId | undefined;
  const propsRaw = process.argv[3] ?? '{}';

  if (!templateId || !EMAIL_REGISTRY[templateId]) {
    process.stderr.write(
      JSON.stringify({
        error: `Unknown template: ${templateId ?? '(missing)'}`,
        available: Object.keys(EMAIL_REGISTRY),
      }),
    );
    process.exit(1);
  }

  let props: Record<string, unknown>;
  try {
    props = JSON.parse(propsRaw) as Record<string, unknown>;
  } catch {
    process.stderr.write(JSON.stringify({ error: 'Invalid JSON props' }));
    process.exit(1);
  }

  const entry = EMAIL_REGISTRY[templateId];
  const element = React.createElement(entry.component, props);
  const html = await render(element);
  const text = await render(element, { plainText: true });
  const subject =
    typeof entry.subject === 'function' ? entry.subject(props) : entry.subject;

  process.stdout.write(JSON.stringify({ html, text, subject }));
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  process.stderr.write(JSON.stringify({ error: message }));
  process.exit(1);
});
