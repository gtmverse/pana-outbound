import ChatNotesPanel from "@/components/notes/ChatNotesPanel";
import { OverviewSection } from "@/components/leads/lead-overview-section";

interface LeadOverviewNotesPreviewProps {
  workspaceId: string;
  leadId: string;
  canEdit?: boolean;
}

export default function LeadOverviewNotesPreview({
  workspaceId,
  leadId,
  canEdit = false,
}: LeadOverviewNotesPreviewProps) {
  if (!workspaceId || !leadId) return null;

  return (
    <OverviewSection title="Notes">
      <ChatNotesPanel
        workspaceId={workspaceId}
        notesUrl={`/v1/${workspaceId}/leads/${leadId}/notes/`}
        noteDeleteUrl={(noteId) =>
          `/v1/${workspaceId}/leads/${leadId}/notes/${noteId}/`
        }
        attachmentModule="lead_note"
        canEdit={canEdit}
      />
    </OverviewSection>
  );
}
