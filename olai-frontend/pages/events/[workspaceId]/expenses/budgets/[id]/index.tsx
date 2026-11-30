// @ts-nocheck
import { useState, useEffect } from "react";
import { useRouter } from "next/router";
import MainLayout from "@/components/main-layout";
import useSWR from "swr";
import apiClient from "@/lib/apiClient";
import expenseService from "@/lib/expenseService";
import { usePermissions } from "@/lib/permissions";
import { useHeader } from "@/lib/HeaderContext";
import { SectionLoader } from "@/components/ui/loader";
import { DeleteDialog } from "@/components/ui/delete-dialog";
import { Button } from "@/components/ui/button";
import { Pencil, Trash2 } from "lucide-react";
import toast from "react-hot-toast";
import BudgetRecordSidebar from "@/components/expenses/budgets/budget-record-sidebar";
import BudgetDetailTabs, {
  budgetDetailTabLabel,
  type BudgetDetailTabId,
} from "@/components/expenses/budgets/budget-detail-tabs";
import BudgetDetailOverview from "@/components/expenses/budgets/budget-detail-overview";
import BudgetAllocations from "@/components/expenses/budgets/budget-allocations";
import {
  BUDGET_HEADER_BTN_OUTLINE,
  BUDGET_HEADER_BTN_ICON,
  BUDGET_HEADER_ICON,
} from "@/lib/budget-detail-ui";
import {
  RECORD_DETAIL_BG,
  navigateToRecordList,
  recordDetailBgClass,
  recordDetailTabContentClass,
} from "@/lib/record-detail-ui";
import { cn } from "@/lib/utils";

export default function BudgetDetailPage() {
  const router = useRouter();
  const { id, tab } = router.query;
  const budgetId = Array.isArray(id) ? id[0] : id;

  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = userData?.active_workspace?.id;
  const workspaceCurrency = userData?.active_workspace?.currency || "USD";

  const { canEdit, canDelete } = usePermissions(workspaceId);
  const canEditBudget = canEdit("budget");
  const canDeleteBudget = canDelete("budget");

  const [budget, setBudget] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<BudgetDetailTabId>(
    tab === "allocations" ? "allocations" : "overview",
  );

  const { setTitle, setSubtitle, setActions, clearHeader } = useHeader();

  useEffect(() => {
    if (!workspaceId || !budgetId) return;
    setLoading(true);
    expenseService
      .getBudget(workspaceId, budgetId)
      .then(setBudget)
      .catch(() => toast.error("Failed to load budget"))
      .finally(() => setLoading(false));
  }, [workspaceId, budgetId]);

  useEffect(() => {
    if (tab === "allocations") setActiveTab("allocations");
    else if (tab === "overview") setActiveTab("overview");
  }, [tab]);

  useEffect(() => {
    if (loading || !budget) {
      setTitle(loading ? "Loading…" : "Budget");
      setSubtitle(null);
      setActions(null);
      return;
    }

    setTitle(budget.title || budget.event_title || "Budget");
    setSubtitle(
      <span className="text-sm font-medium uppercase tracking-wider text-gray-500">
        {budgetDetailTabLabel(activeTab)}
      </span>,
    );

    setActions(
      <div className="flex items-center gap-1.5">
        {canEditBudget && (
          <Button
            variant="outline"
            className={BUDGET_HEADER_BTN_OUTLINE}
            onClick={() => setActiveTab("allocations")}
          >
            <Pencil className={BUDGET_HEADER_ICON} />
            Edit allocations
          </Button>
        )}
        {canDeleteBudget && (
          <Button
            type="button"
            variant="outline"
            className={BUDGET_HEADER_BTN_ICON}
            onClick={() => setDeleteDialogOpen(true)}
            aria-label="Delete budget"
          >
            <Trash2 className={BUDGET_HEADER_ICON} />
          </Button>
        )}
      </div>,
    );
  }, [
    loading,
    budget,
    activeTab,
    canEditBudget,
    canDeleteBudget,
    setTitle,
    setSubtitle,
    setActions,
  ]);

  useEffect(() => () => clearHeader(), [clearHeader]);

  const confirmDelete = async () => {
    if (!workspaceId || !budget) return;
    try {
      await expenseService.deleteBudget(workspaceId, budget.id);
      toast.success("Budget deleted");
      navigateToRecordList(router);
    } catch {
      toast.error("Failed to delete budget");
      throw new Error("delete failed");
    }
  };

  const allocationCount = Object.keys(budget?.category_allocations || {}).length;

  if (!workspaceId) return null;

  if (loading) {
    return (
      <div className="flex h-full min-h-0 flex-col bg-white">
        <div
          className={cn(
            "flex flex-1 items-center justify-center p-8",
            recordDetailBgClass,
          )}
          style={{ backgroundColor: RECORD_DETAIL_BG }}
        >
          <SectionLoader />
        </div>
      </div>
    );
  }

  if (!budget) {
    return (
      <div
        className={cn(
          "flex h-full flex-col items-center justify-center gap-3 p-8",
          recordDetailBgClass,
        )}
        style={{ backgroundColor: RECORD_DETAIL_BG }}
      >
        <p className="text-sm text-gray-500">Budget not found.</p>
        <Button
          variant="outline"
          onClick={() => navigateToRecordList(router)}
        >
          Back to budgets
        </Button>
      </div>
    );
  }

  return (
    <>
      <DeleteDialog
        open={deleteDialogOpen}
        onOpenChange={setDeleteDialogOpen}
        onConfirm={confirmDelete}
        title="Delete this budget?"
        description={`"${budget.title || budget.event_title || "This budget"}" will be removed. The linked event will not be deleted.`}
        confirmText="Delete budget"
      />
      <div className="flex h-full min-h-0 flex-col bg-white">
        <BudgetDetailTabs
          activeTab={activeTab}
          allocationCount={allocationCount}
          onChange={setActiveTab}
        />

        <div
          className={cn(
            "flex min-h-0 min-w-0 flex-1 flex-col",
            recordDetailBgClass,
            activeTab === "overview" && "lg:flex-row",
          )}
          style={{ backgroundColor: RECORD_DETAIL_BG }}
        >
          {activeTab === "overview" ? (
            <BudgetRecordSidebar
              budget={budget}
              workspaceId={workspaceId}
              workspaceCurrency={workspaceCurrency}
              canEdit={canEditBudget}
              onBudgetUpdate={setBudget}
            />
          ) : null}

          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className={recordDetailTabContentClass(activeTab)}>
              {activeTab === "overview" && (
                <BudgetDetailOverview
                  budget={budget}
                  workspaceId={workspaceId}
                  workspaceCurrency={workspaceCurrency}
                  canEdit={canEditBudget}
                />
              )}
              {activeTab === "allocations" && (
                <BudgetAllocations
                  budget={budget}
                  workspaceId={workspaceId}
                  canEdit={canEditBudget}
                  onBudgetUpdate={setBudget}
                />
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

BudgetDetailPage.getLayout = function getLayout(page) {
  return <MainLayout>{page}</MainLayout>;
};
