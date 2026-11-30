// @ts-nocheck
"use client";

import React, { useState, useEffect, useRef } from "react";
import { useRouter } from "next/router";
import MainLayout from "@/components/main-layout";
import {
  EDIT_EXPENSE_FORM_ID,
  EditExpenseForm,
  InvoicePreviewPanel,
} from "@/components/expenses/expense-edit-form";
import {
  EXPENSE_HEADER_BTN,
  EXPENSE_HEADER_BTN_OUTLINE,
  EXPENSE_HEADER_ICON,
} from "@/lib/expense-detail-ui";
import { SectionLoader } from "@/components/ui/loader";
import apiClient from "@/lib/apiClient";
import expenseService from "@/lib/expenseService";
import useSWR from "swr";
import { Button } from "@/components/ui/button";
import { useHeader } from "@/lib/HeaderContext";
import { ArrowLeft, Loader2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  RECORD_DETAIL_BG,
  recordDetailBgClass,
} from "@/lib/record-detail-ui";
import { workspacePath } from "@/lib/workspacePath";
import { toast } from "react-hot-toast";
import { usePermissions } from "@/lib/permissions";

function consumeExpenseOcrHandoff(expenseId: string) {
  try {
    const key = `expense-ocr-merge:${expenseId}`;
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    sessionStorage.removeItem(key);
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export default function EditExpensePage() {
  const router = useRouter();
  const { id } = router.query;

  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = userData?.active_workspace?.id;

  const { canEdit, buildScopedPermissions } = usePermissions(workspaceId);
  const permissions = {
    canEdit: canEdit("expense"),
  };
  const eventExpensesPermissions = buildScopedPermissions("expenses");

  const { setTitle, setSubtitle, setActions, clearHeader } = useHeader();

  const [expense, setExpense] = useState(null);
  const [loading, setLoading] = useState(true);
  const [pendingOcr, setPendingOcr] = useState(null);
  const [editSaving, setEditSaving] = useState(false);
  const navigationGuardRef = useRef(null);

  const detailHref =
    workspaceId && expense?.id
      ? workspacePath(workspaceId, `/expenses/${expense.id}`)
      : null;

  useEffect(() => {
    if (!workspaceId || !id) return;
    setLoading(true);
    expenseService
      .getExpense(workspaceId, id)
      .then((exp) => {
        setExpense(exp);
        const handoff = consumeExpenseOcrHandoff(String(id));
        if (handoff) setPendingOcr(handoff);
      })
      .catch(() => toast.error("Failed to load expense"))
      .finally(() => setLoading(false));
  }, [workspaceId, id]);

  useEffect(() => {
    if (loading || !expense) {
      setTitle(loading ? "Loading…" : "Expense");
      setSubtitle(null);
      setActions(null);
      return;
    }

    const allowed =
      permissions.canEdit && eventExpensesPermissions.canEdit;

    if (!allowed) {
      setTitle(expense.name || "Expense Details");
      setSubtitle(
        <span className="text-sm font-medium uppercase tracking-wider text-gray-500">
          View only
        </span>,
      );
      setActions(null);
      return;
    }

    setTitle(expense.name || "Expense Details");
    setSubtitle(
      <span className="text-sm font-medium uppercase tracking-wider text-gray-500">
        Editing
      </span>,
    );

    setActions(
      <div className="flex items-center gap-1.5">
        <Button
          size="sm"
          variant="outline"
          className={EXPENSE_HEADER_BTN_OUTLINE}
          onClick={() => {
            if (!detailHref) return;
            const guard = navigationGuardRef.current;
            if (guard) {
              guard.requestLeave(detailHref);
            } else {
              router.push(detailHref);
            }
          }}
        >
          <X className={EXPENSE_HEADER_ICON} /> Cancel
        </Button>
        <Button
          size="sm"
          type="submit"
          form={EDIT_EXPENSE_FORM_ID}
          disabled={editSaving}
          className={`${EXPENSE_HEADER_BTN} bg-primary text-primary-foreground hover:bg-primary/90`}
        >
          {editSaving ? (
            <>
              <Loader2 className={`${EXPENSE_HEADER_ICON} animate-spin`} />
              Saving…
            </>
          ) : (
            "Update expense"
          )}
        </Button>
      </div>,
    );
  }, [
    loading,
    expense,
    editSaving,
    detailHref,
    router,
    workspaceId,
    permissions.canEdit,
    eventExpensesPermissions.canEdit,
  ]);

  useEffect(() => {
    return () => clearHeader();
  }, []);

  useEffect(() => {
    if (loading || !expense || !workspaceId) return;
    const allowed =
      permissions.canEdit && eventExpensesPermissions.canEdit;
    if (!allowed) {
      router.replace(workspacePath(workspaceId, `/expenses/${expense.id}`));
    }
  }, [
    loading,
    expense,
    workspaceId,
    permissions.canEdit,
    eventExpensesPermissions.canEdit,
    router,
  ]);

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

  if (!expense) {
    return (
      <div
        className={cn(
          "flex flex-1 flex-col items-center justify-center gap-4 p-8",
          recordDetailBgClass,
        )}
        style={{ backgroundColor: RECORD_DETAIL_BG }}
      >
        <p className="text-gray-500">Expense not found.</p>
        <Button
          variant="outline"
          onClick={() => router.push(workspacePath(workspaceId, "/expenses"))}
        >
          <ArrowLeft className="w-4 h-4 mr-2" /> Back to Expenses
        </Button>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50/50 flex flex-col">
      <div className="flex-1 flex overflow-hidden">
        <div className="w-[420px] shrink-0 border-r border-gray-100 bg-white flex flex-col overflow-hidden">
          <InvoicePreviewPanel
            invoices={expense.invoices ?? []}
            workspaceId={workspaceId}
            expenseId={expense.id}
            onInvoiceAdded={(inv) =>
              setExpense((prev) => ({
                ...prev,
                invoices: [...(prev.invoices ?? []), inv],
              }))
            }
            onInvoiceRemoved={(invoiceId) =>
              setExpense((prev) => ({
                ...prev,
                invoices: (prev.invoices ?? []).filter(
                  (i) => i.id !== invoiceId,
                ),
              }))
            }
            onOcrComplete={(result) => setPendingOcr(result)}
          />
        </div>

        <div className="flex-1 overflow-y-auto">
          <div className="max-w-2xl mx-auto px-8 py-8">
            <div className="mb-6">
              <h2 className="text-base font-bold text-gray-900">
                Edit Expense
              </h2>
              <p className="text-xs text-gray-400 mt-0.5">
                Make changes and save.
              </p>
            </div>
            <EditExpenseForm
              workspaceId={workspaceId}
              expense={expense}
              onSavingChange={setEditSaving}
              navigationGuardRef={navigationGuardRef}
              onSuccess={(updated) => {
                setExpense(updated);
                const href = workspacePath(
                  workspaceId,
                  `/expenses/${expense.id}`,
                );
                const guard = navigationGuardRef.current;
                if (guard) {
                  guard.navigateAfterSave(href);
                  return;
                }
                router.push(href);
              }}
              ocrToMerge={pendingOcr}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

EditExpensePage.getLayout = function getLayout(page) {
  return <MainLayout>{page}</MainLayout>;
};
