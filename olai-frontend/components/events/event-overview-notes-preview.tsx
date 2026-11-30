import ChatNotesPanel from "@/components/notes/ChatNotesPanel";
import { cn } from "@/lib/utils";
import {
  recordDetailCardClass,
  recordDetailCardHeaderClass,
} from "@/lib/record-detail-ui";

interface EventOverviewNotesPreviewProps {
  workspaceId: string;
  eventId: string;
  canEdit?: boolean;
}

export default function EventOverviewNotesPreview({
  workspaceId,
  eventId,
  canEdit = false,
}: EventOverviewNotesPreviewProps) {
  if (!workspaceId || !eventId) return null;

  return (
    <section className={recordDetailCardClass}>
      <div
        className={cn(
          "flex items-center justify-between px-4 py-3",
          recordDetailCardHeaderClass,
        )}
      >
        <h3 className="text-sm font-semibold text-gray-900">Notes</h3>
      </div>
      <div className="px-4 py-3">
        <ChatNotesPanel
          workspaceId={workspaceId}
          notesUrl={`/v1/${workspaceId}/events/${eventId}/notes/`}
          noteDeleteUrl={(noteId) =>
            `/v1/${workspaceId}/events/${eventId}/notes/${noteId}/`
          }
          attachmentModule="event_note"
          canEdit={canEdit}
        />
      </div>
    </section>
  );
}
