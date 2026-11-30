import ChatNotesPanel from "@/components/notes/ChatNotesPanel";
import { BUDGET_DETAIL_SECTION } from "@/lib/budget-detail-ui";
import { cn } from "@/lib/utils";

interface BudgetOverviewNotesPreviewProps {
  workspaceId: string;
  budgetId: string;
  canEdit?: boolean;
}

export default function BudgetOverviewNotesPreview({
  workspaceId,
  budgetId,
  canEdit = false,
}: BudgetOverviewNotesPreviewProps) {
  if (!workspaceId || !budgetId) return null;

  return (
    <section className={cn(BUDGET_DETAIL_SECTION)}>
      <div className="border-b border-[#e5e7eb] px-4 py-3">
        <h3 className="text-sm font-semibold text-gray-900">Notes</h3>
      </div>
      <div className="px-4 py-3">
        <ChatNotesPanel
          workspaceId={workspaceId}
          notesUrl={`/v1/${workspaceId}/expenses/budgets/${budgetId}/notes/`}
          noteDeleteUrl={(noteId) =>
            `/v1/${workspaceId}/expenses/budgets/${budgetId}/notes/${noteId}/`
          }
          attachmentModule="budget_note"
          canEdit={canEdit}
        />
      </div>
    </section>
  );
}
