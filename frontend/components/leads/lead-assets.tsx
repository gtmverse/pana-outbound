import RecordAssets from "@/components/assets/record-assets";

interface LeadAssetsProps {
  leadId: string;
  workspaceId: string;
  permissions?: {
    canCreate: boolean;
    canView: boolean;
    canEdit: boolean;
    canDelete: boolean;
  };
}

export default function LeadAssets({
  leadId,
  workspaceId,
  permissions,
}: LeadAssetsProps) {
  return (
    <RecordAssets
      module="lead"
      leadId={leadId}
      workspaceId={workspaceId}
      permissions={permissions}
    />
  );
}
