import ChatNotesPanel from "@/components/notes/ChatNotesPanel";
import { DEMO_BOOKING_DETAIL_SECTION } from "@/lib/demo-booking-detail-ui";
import { cn } from "@/lib/utils";

interface DemoBookingOverviewNotesPreviewProps {
  workspaceId: string;
  bookingId: string;
  canEdit?: boolean;
}

export default function DemoBookingOverviewNotesPreview({
  workspaceId,
  bookingId,
  canEdit = false,
}: DemoBookingOverviewNotesPreviewProps) {
  if (!workspaceId || !bookingId) return null;

  return (
    <section className={cn(DEMO_BOOKING_DETAIL_SECTION, "flex flex-col")}>
      <div className="border-b border-[#e5e7eb] px-4 py-3">
        <h3 className="text-sm font-semibold text-gray-900">Notes</h3>
      </div>
      <div className="px-4 py-3">
        <ChatNotesPanel
          workspaceId={workspaceId}
          notesUrl={`/v1/${workspaceId}/demo-bookings/${bookingId}/notes/`}
          noteDeleteUrl={(noteId) =>
            `/v1/${workspaceId}/demo-bookings/${bookingId}/notes/${noteId}/`
          }
          attachmentModule="demo_booking_note"
          canEdit={canEdit}
        />
      </div>
    </section>
  );
}
