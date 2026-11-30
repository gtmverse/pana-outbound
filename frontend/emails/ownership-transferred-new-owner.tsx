import * as React from 'react';
import { StudioLayout, STitle, SText, SPrimaryButton, SInfoBox } from './components/StudioLayout';

interface OwnershipTransferredNewOwnerEmailProps {
  workspace_name?:       string;
  previous_owner_name?:  string;
  previous_owner_email?: string;
  settings_link?:        string;
}

export default function OwnershipTransferredNewOwnerEmail({
  workspace_name       = 'Acme Events',
  previous_owner_name  = 'Jordan Lee',
  previous_owner_email = 'jordan@acme.com',
  settings_link        = 'https://app.pana.space/settings/workspace',
}: OwnershipTransferredNewOwnerEmailProps) {
  return (
    <StudioLayout preview={`You're now the owner of ${workspace_name} on Pana Space.`} eyebrow="Workspace">
      <STitle>You're the new owner of {workspace_name}</STitle>
      <SText>
        <strong style={{ color: '#000' }}>{previous_owner_name}</strong> ({previous_owner_email}) has
        transferred ownership of <strong style={{ color: '#000' }}>{workspace_name}</strong> to you.
      </SText>
      <SInfoBox variant="info">
        As the owner you now control <strong>billing, workspace settings, and member management</strong>.
      </SInfoBox>
      <SText muted>
        {previous_owner_name} remains a member of the workspace with their current role unless they choose to leave.
      </SText>
      <SPrimaryButton href={settings_link}>Go to workspace settings →</SPrimaryButton>
    </StudioLayout>
  );
}

OwnershipTransferredNewOwnerEmail.PreviewProps = {
  workspace_name:       'Acme Events',
  previous_owner_name:  'Jordan Lee',
  previous_owner_email: 'jordan@acme.com',
  settings_link:        'https://app.pana.space/settings/workspace',
} as OwnershipTransferredNewOwnerEmailProps;
