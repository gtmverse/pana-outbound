import * as React from 'react';
import { BareboneLayout, BTitle, BText, BButton, BInfoBox } from './components/BareboneLayout';

interface OwnershipTransferredPreviousOwnerEmailProps {
  workspace_name?:  string;
  new_owner_name?:  string;
  new_owner_email?: string;
  settings_link?:   string;
}

export default function OwnershipTransferredPreviousOwnerEmail({
  workspace_name  = 'Acme Events',
  new_owner_name  = 'Sam Rivera',
  new_owner_email = 'sam@acme.com',
  settings_link   = 'https://app.pana.space/settings/workspace',
}: OwnershipTransferredPreviousOwnerEmailProps) {
  return (
    <BareboneLayout preview={`Ownership of ${workspace_name} has been transferred.`}>
      <BTitle>Ownership of {workspace_name} transferred</BTitle>
      <BText>
        You've successfully transferred ownership of{' '}
        <strong style={{ color: '#0a0a0a' }}>{workspace_name}</strong> to{' '}
        <strong style={{ color: '#0a0a0a' }}>{new_owner_name}</strong> ({new_owner_email}).
      </BText>
      <BInfoBox variant="success">
        ✓ Transfer complete. {new_owner_name} is now the workspace owner.
      </BInfoBox>
      <BText>
        You remain a member of <strong style={{ color: '#0a0a0a' }}>{workspace_name}</strong> with
        your current role. Nothing else has changed for your access.
      </BText>
      <BButton href={settings_link}>View workspace settings →</BButton>
    </BareboneLayout>
  );
}

OwnershipTransferredPreviousOwnerEmail.PreviewProps = {
  workspace_name:  'Acme Events',
  new_owner_name:  'Sam Rivera',
  new_owner_email: 'sam@acme.com',
  settings_link:   'https://app.pana.space/settings/workspace',
} as OwnershipTransferredPreviousOwnerEmailProps;
