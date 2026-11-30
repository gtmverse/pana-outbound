import ChatNotesPanel from "@/components/notes/ChatNotesPanel";
import { cn } from "@/lib/utils";

const EXPENSE_DETAIL_SECTION =
  "rounded-xl border border-[#e5e7eb] bg-white overflow-hidden";

interface ExpenseOverviewNotesPreviewProps {
  workspaceId: string;
  expenseId: string;
  canEdit?: boolean;
}

export default function ExpenseOverviewNotesPreview({
  workspaceId,
  expenseId,
  canEdit = false,
}: ExpenseOverviewNotesPreviewProps) {
  if (!workspaceId || !expenseId) return null;

  return (
    <section className={cn(EXPENSE_DETAIL_SECTION)}>
      <div className="border-b border-[#e5e7eb] px-4 py-3">
        <h3 className="text-sm font-semibold text-gray-900">Notes</h3>
      </div>
      <div className="px-4 py-3">
        <ChatNotesPanel
          workspaceId={workspaceId}
          notesUrl={`/v1/${workspaceId}/expenses/items/${expenseId}/notes/`}
          noteDeleteUrl={(noteId) =>
            `/v1/${workspaceId}/expenses/items/${expenseId}/notes/${noteId}/`
          }
          attachmentModule="expense_note"
          canEdit={canEdit}
        />
      </div>
    </section>
  );
}
