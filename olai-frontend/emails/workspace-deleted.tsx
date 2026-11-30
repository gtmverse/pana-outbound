import * as React from 'react';
import { StudioLayout, STitle, SText, SPrimaryButton, SInfoBox } from './components/StudioLayout';

interface WorkspaceDeletedEmailProps {
  workspace_name?:    string;
  deleted_by_name?:   string;
  deleted_by_email?:  string;
  onboarding_url?:    string;
}

export default function WorkspaceDeletedEmail({
  workspace_name   = 'Acme Events',
  deleted_by_name  = 'Jordan Lee',
  deleted_by_email = 'jordan@acme.com',
  onboarding_url   = 'https://app.pana.space/new-workspace',
}: WorkspaceDeletedEmailProps) {
  return (
    <StudioLayout preview={`${workspace_name} has been permanently deleted on Pana Space.`} eyebrow="Workspace" danger>
      <STitle>{workspace_name} has been deleted</STitle>
      <SText>
        <strong style={{ color: '#000' }}>{deleted_by_name}</strong> ({deleted_by_email}) has
        permanently deleted the workspace <strong style={{ color: '#000' }}>{workspace_name}</strong>.
      </SText>
      <SInfoBox variant="warning">
        All events, leads, team data, and settings for this workspace have been removed and cannot be recovered.
      </SInfoBox>
      <SText>
        Your personal Pana Space account is unaffected. You can create a new workspace anytime.
      </SText>
      <SPrimaryButton href={onboarding_url}>Create a new workspace →</SPrimaryButton>
    </StudioLayout>
  );
}

WorkspaceDeletedEmail.PreviewProps = {
  workspace_name:   'Acme Events',
  deleted_by_name:  'Jordan Lee',
  deleted_by_email: 'jordan@acme.com',
  onboarding_url:   'https://app.pana.space/new-workspace',
} as WorkspaceDeletedEmailProps;
