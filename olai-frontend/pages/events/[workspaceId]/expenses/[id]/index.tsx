// @ts-nocheck
"use client";

import React, { useState, useEffect } from "react";
import { useRouter } from "next/router";
import MainLayout from "@/components/main-layout";
import ExpenseDetailTabs, {
  expenseDetailTabLabel,
  type ExpenseDetailTabId,
} from "@/components/expenses/expense-detail-tabs";
import ExpenseRecordSidebar from "@/components/expenses/expense-record-sidebar";
import {
  EXPENSE_HEADER_BTN_OUTLINE,
  EXPENSE_HEADER_BTN_ICON,
  EXPENSE_HEADER_ICON,
} from "@/lib/expense-detail-ui";
import { SectionLoader } from "@/components/ui/loader";
import apiClient from "@/lib/apiClient";
import { getPlanSegmentFromMe } from "@/lib/authConfig";
import expenseService from "@/lib/expenseService";
import useSWR from "swr";
import { Button } from "@/components/ui/button";
import { AttachmentManager } from "@/components/ui/attachment-manager";
import ExpenseActivityLog from "@/components/expenses/ExpenseActivityLog";
import { useHeader } from "@/lib/HeaderContext";
import { DeleteDialog } from "@/components/ui/delete-dialog";
import {
  ArrowLeft,
  Pencil,
  FileText,
  ExternalLink,
  Loader2,
  Plus,
  CheckCircle2,
  Trash2,
  FilePlus2,
} from "lucide-react";
import { ExpenseDetailOverview } from "@/components/expenses/expense-detail-overview";
import { SavedInvoiceModal } from "@/components/expenses/expense-edit-form";
import { cn } from "@/lib/utils";
import {
  RECORD_DETAIL_BG,
  recordDetailBgClass,
  recordDetailTabContentClass,
} from "@/lib/record-detail-ui";
import { workspacePath } from "@/lib/workspacePath";
import { toast } from "react-hot-toast";
import { format, parseISO } from "date-fns";
import { usePermissions } from "@/lib/permissions";

const EXPENSE_OCR_HANDOFF_KEY = (expenseId: string) =>
  `expense-ocr-merge:${expenseId}`;

function stashExpenseOcrHandoff(expenseId: string, result: unknown) {
  try {
    sessionStorage.setItem(
      EXPENSE_OCR_HANDOFF_KEY(expenseId),
      JSON.stringify(result),
    );
  } catch {
    // ignore quota / private mode
  }
}

function formatDate(d: string) {
  if (!d) return "—";
  try {
    return format(parseISO(d), "d MMM yyyy");
  } catch {
    return d;
  }
}

const EXPENSE_DETAIL_SECTION =
  "rounded-xl border border-[#e5e7eb] bg-white overflow-hidden";

function InvoiceCard({
  invoice,
  onPreview,
  onRemove,
  removing,
}: {
  invoice: any;
  onPreview: (inv: any) => void;
  onRemove: (inv: any) => void;
  removing: boolean;
}) {
  const isPdf = invoice.file_type === "pdf";
  const fileSizeKb = invoice.file_size
    ? `${(invoice.file_size / 1024).toFixed(0)} KB`
    : null;

  return (
    <div className="group flex flex-col overflow-hidden rounded-xl border border-[#e5e7eb] bg-white transition-colors hover:border-gray-300">
      {/* Preview area */}
      <div
        className="relative aspect-[4/3] bg-gray-50 flex items-center justify-center overflow-hidden cursor-pointer"
        onClick={() => onPreview(invoice)}
      >
        {isPdf ? (
          <div className="flex flex-col items-center gap-2">
            <div className="p-3 bg-red-50 rounded-xl">
              <FileText className="w-10 h-10 text-red-400" />
            </div>
            <span className="text-xs font-bold text-red-400 uppercase tracking-wide">
              PDF
            </span>
          </div>
        ) : (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={invoice.file_url}
            alt="Invoice"
            className="w-full h-full object-cover hover:opacity-90 transition-opacity"
          />
        )}

        {/* Hover overlay */}
        <div className="absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-colors flex items-center justify-center">
          <div className="opacity-0 group-hover:opacity-100 transition-opacity bg-white/90 rounded-full p-2 shadow">
            <ExternalLink className="w-4 h-4 text-gray-700" />
          </div>
        </div>

        {/* Remove button */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRemove(invoice);
          }}
          disabled={removing}
          className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity bg-white/90 hover:bg-red-50 text-gray-400 hover:text-red-500 rounded-full p-1.5 shadow"
          title="Remove invoice"
        >
          {removing ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Trash2 className="w-3.5 h-3.5" />
          )}
        </button>

        {/* OCR status badge */}
        {invoice.ocr_status === "completed" && (
          <div className="absolute bottom-2 left-2">
            <span className="flex items-center gap-1 text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-green-100 text-green-600 border border-green-200">
              <CheckCircle2 className="w-2.5 h-2.5" /> Scanned
            </span>
          </div>
        )}
        {invoice.ocr_status === "processing" && (
          <div className="absolute bottom-2 left-2">
            <span className="flex items-center gap-1 text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-blue-100 text-blue-600 border border-blue-200">
              <Loader2 className="w-2.5 h-2.5 animate-spin" /> Scanning…
            </span>
          </div>
        )}
      </div>

      {/* Info footer */}
      <div className="p-3 flex flex-col gap-0.5">
        <p className="text-xs font-semibold text-gray-800 truncate">
          {invoice.invoice_number
            ? `#${invoice.invoice_number}`
            : invoice.vendor_name || "Invoice"}
        </p>
        <div className="flex items-center justify-between gap-2">
          <p className="text-[10px] text-gray-400 truncate">
            {invoice.vendor_name || invoice.file_type?.toUpperCase()}
          </p>
          {fileSizeKb && (
            <p className="text-[10px] text-gray-400 shrink-0">{fileSizeKb}</p>
          )}
        </div>
        {invoice.invoice_date && (
          <p className="text-[10px] text-gray-400">
            {formatDate(invoice.invoice_date)}
          </p>
        )}
        {invoice.total_amount && (
          <p className="text-xs font-bold text-gray-700 mt-0.5">
            {invoice.currency || ""} {invoice.total_amount}
          </p>
        )}
      </div>
    </div>
  );
}

function InvoicesTab({
  expense,
  workspaceId,
  isEdit,
  onInvoiceAdded,
  onInvoiceRemoved,
  onOcrComplete,
}: {
  expense: any;
  workspaceId: string;
  isEdit: boolean;
  onInvoiceAdded: (inv: any) => void;
  onInvoiceRemoved: (id: string) => void;
  onOcrComplete: (result: any) => void;
}) {
  const [previewInvoice, setPreviewInvoice] = useState<any | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [scanningLabel, setScanningLabel] = useState<string | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const invoices: any[] = Array.isArray(expense.invoices)
    ? expense.invoices
    : [];

  const handleRemove = async (inv: any) => {
    if (
      !window.confirm(
        `Remove invoice "${inv.invoice_number || inv.vendor_name || "this invoice"}"? The file will be permanently deleted.`,
      )
    )
      return;
    setRemovingId(inv.id);
    try {
      await expenseService.deleteInvoice(workspaceId, inv.id);
      onInvoiceRemoved(inv.id);
      toast.success("Invoice removed");
    } catch (err: any) {
      toast.error(err?.message || "Failed to remove invoice");
    } finally {
      setRemovingId(null);
    }
  };

  const handleAddFiles = async (files: FileList | null) => {
    if (!files?.length || !workspaceId) return;
    setUploading(true);
    for (const file of Array.from(files)) {
      const isImage = file.type.startsWith("image/");
      const isPDF = file.type === "application/pdf";
      if (!isImage && !isPDF) {
        toast.error(`${file.name}: only PDF or image allowed`);
        continue;
      }
      if (file.size > 10 * 1024 * 1024) {
        toast.error(`${file.name}: exceeds 10 MB`);
        continue;
      }
      try {
        const invoice = await expenseService.uploadInvoice(
          workspaceId,
          file,
          () => { },
        );
        await expenseService.updateExpense(workspaceId, expense.id, {
          invoice_ids: [...invoices.map((i: any) => i.id), invoice.id],
        });
        onInvoiceAdded({ ...invoice });
        toast.success(`${file.name} uploaded — scanning…`);
        setScanningLabel(`Scanning ${file.name}…`);
        expenseService
          .pollInvoiceOcr(workspaceId, invoice.id, {
            intervalMs: 3000,
            maxAttempts: 20,
            onStatusChange: () => { },
          })
          .then((result: any) => {
            setScanningLabel(null);
            if (result.ocr_status === "completed") {
              toast.success(`${file.name} scanned`);
              onOcrComplete?.({ ...invoice, ...result });
            } else {
              toast.error(`OCR failed for ${file.name}`);
            }
          })
          .catch(() => {
            setScanningLabel(null);
            toast.error(`OCR scan failed for ${file.name}`);
          });
      } catch (err: any) {
        toast.error(err?.message || `Failed to upload ${file.name}`);
      }
    }
    setUploading(false);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <div className={EXPENSE_DETAIL_SECTION}>
        <div className="flex items-center justify-between border-b border-[#e5e7eb] px-4 py-3">
          <div>
            <h3 className="text-sm font-semibold text-gray-900">
              Invoices
              {invoices.length > 0 && (
                <span className="ml-2 rounded bg-gray-100 px-1.5 py-0.5 text-xs font-medium text-gray-600">
                  {invoices.length}
                </span>
              )}
            </h3>
          </div>
          <div className="flex items-center gap-2">
            {scanningLabel && (
              <span className="flex items-center gap-1 text-xs font-medium text-gray-500">
                <Loader2 className="h-3 w-3 animate-spin" /> {scanningLabel}
              </span>
            )}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#e5e7eb] bg-white px-3 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 disabled:opacity-50"
            >
              {uploading ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Uploading…
                </>
              ) : (
                <>
                  <Plus className="w-3.5 h-3.5" /> Add Invoice
                </>
              )}
            </button>
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,image/*"
          multiple
          className="hidden"
          onChange={(e) => handleAddFiles(e.target.files)}
        />

        <div className="p-4">
          {invoices.length === 0 ? (
            <div
              className="flex cursor-pointer flex-col items-center justify-center rounded-md border border-dashed border-gray-200 bg-gray-50/60 py-8 text-center transition-colors hover:border-gray-300 hover:bg-gray-50"
              onClick={() => fileInputRef.current?.click()}
            >
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full border border-[#e5e7eb] bg-gray-50">
                <FilePlus2 className="h-6 w-6 text-gray-400" />
              </div>
              <p className="text-sm font-medium text-gray-900">
                Drop PDF or image
              </p>
              <p className="mt-0.5 text-xs text-gray-400">PDF, PNG, JPG · 10 MB</p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
              {invoices.map((inv) => (
                <InvoiceCard
                  key={inv.id}
                  invoice={inv}
                  onPreview={setPreviewInvoice}
                  onRemove={handleRemove}
                  removing={removingId === inv.id}
                />
              ))}
              <div
                className="flex aspect-[4/3] cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[#e5e7eb] transition-colors hover:border-gray-300 hover:bg-gray-50/50"
                onClick={() => fileInputRef.current?.click()}
              >
                <Plus className="h-6 w-6 text-gray-400" />
                <span className="text-xs font-medium text-gray-500">
                  Add more
                </span>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className={EXPENSE_DETAIL_SECTION}>
        <div className="border-b border-[#e5e7eb] px-4 py-3">
          <h3 className="text-sm font-semibold text-gray-900">
            Other documents
          </h3>
          <p className="mt-0.5 text-xs text-gray-500">
            Receipts, approvals, and supporting files
          </p>
        </div>
        <div className="p-4">
          <AttachmentManager
            workspaceId={workspaceId}
            module="expense"
            moduleId={expense.id}
            readOnly={!isEdit}
          />
        </div>
      </div>

      {/* Invoice preview modal */}
      {previewInvoice && (
        <SavedInvoiceModal
          invoice={previewInvoice}
          onClose={() => setPreviewInvoice(null)}
        />
      )}
    </div>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function ExpenseDetailPage() {
  const router = useRouter();
  const { id, edit, tab } = router.query;

  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = userData?.active_workspace?.id;
  const isIndividualPlan =
    Boolean(userData) && getPlanSegmentFromMe(userData) === "individual";

  const { canView, canCreate, canDelete, canEdit, buildScopedPermissions } = usePermissions(workspaceId);

  const permisssions = {
    canCreate: canCreate("expense"),
    canEdit: canEdit("expense"),
    canDelete: canDelete("expense"),
    canView: canView("expense"),
  }

  const eventExpensesPermissions =
    buildScopedPermissions("expenses");

  const workspaceCurrency = userData?.active_workspace?.currency || "USD";

  const { setTitle, setSubtitle, setActions, clearHeader } = useHeader();

  const tabs = [
    { id: "overview", label: "Overview" },
    { id: "invoices", label: "Invoices" },
    { id: "activity", label: "Activity Log" },
  ];

  const [activeTab, setActiveTab] = useState<ExpenseDetailTabId>(
    typeof tab === "string" && tabs.find((t) => t.id === tab)
      ? (tab as ExpenseDetailTabId)
      : "overview",
  );
  const [expense, setExpense] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  useEffect(() => {
    if (!workspaceId || !id) return;
    setLoading(true);
    expenseService
      .getExpense(workspaceId, id as string)
      .then((exp) => setExpense(exp))
      .catch(() => toast.error("Failed to load expense"))
      .finally(() => setLoading(false));
  }, [workspaceId, id]);

  // Legacy ?edit=true → dedicated edit route
  useEffect(() => {
    if (!router.isReady || !workspaceId || !id) return;
    if (edit === "true") {
      router.replace(workspacePath(workspaceId, `/expenses/${id}/edit`));
    }
  }, [router.isReady, edit, workspaceId, id, router]);

  // Sync tab from query param
  useEffect(() => {
    if (typeof tab === "string" && tabs.find((t) => t.id === tab)) {
      setActiveTab(tab as ExpenseDetailTabId);
    }
  }, [tab]);

  // useHeader wiring
  useEffect(() => {
    if (edit === "true") {
      setTitle("Loading…");
      setSubtitle(null);
      setActions(null);
      return;
    }
    if (loading || !expense) {
      setTitle(loading ? "Loading…" : "Expense");
      setSubtitle(null);
      setActions(null);
      return;
    }

    setTitle(expense.name || "Expense Details");
    setSubtitle(
      <span className="text-sm font-medium uppercase tracking-wider text-gray-500">
        {expenseDetailTabLabel(activeTab as ExpenseDetailTabId)}
      </span>,
    );

    const canEditExpense =
      permisssions.canEdit && eventExpensesPermissions.canEdit;
    const canDeleteExpense =
      permisssions.canDelete && eventExpensesPermissions.canDelete;

    setActions(
      <div className="flex items-center gap-1.5">
        {canEditExpense && (
          <Button
            variant="outline"
            className={EXPENSE_HEADER_BTN_OUTLINE}
            onClick={() =>
              router.push(
                workspacePath(workspaceId, `/expenses/${expense.id}/edit`),
              )
            }
          >
            <Pencil className={EXPENSE_HEADER_ICON} />
            Edit expense
          </Button>
        )}
        {canDeleteExpense && (
          <Button
            type="button"
            variant="outline"
            className={EXPENSE_HEADER_BTN_ICON}
            onClick={() => setDeleteDialogOpen(true)}
            aria-label="Delete expense"
          >
            <Trash2 className={EXPENSE_HEADER_ICON} />
          </Button>
        )}
      </div>,
    );
  }, [loading, expense, activeTab, router, workspaceId, edit]);

  useEffect(() => {
    return () => clearHeader();
  }, []);

  const confirmDeleteExpense = async () => {
    try {
      await expenseService.deleteExpense(workspaceId, expense.id);
      toast.success("Expense deleted");
      router.push(workspacePath(workspaceId, "/expenses"));
    } catch (err) {
      toast.error("Failed to delete expense");
      throw err;
    }
  };

  const handleApprove = async () => {
    try {
      await expenseService.approveExpense(workspaceId, expense.id);
      setExpense((p: any) => ({ ...p, status: "approved" }));
      toast.success("Expense approved");
    } catch {
      toast.error("Failed to approve expense");
    }
  };

  const handleReject = async () => {
    try {
      await expenseService.rejectExpense(workspaceId, expense.id);
      setExpense((p: any) => ({ ...p, status: "rejected" }));
      toast.success("Expense rejected");
    } catch {
      toast.error("Failed to reject expense");
    }
  };

  if (!workspaceId) {
    return null;
  }

  if (edit === "true") {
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

  // ── VIEW MODE: tabbed layout ─────────────────────────────────────────────────
  return (
    <>
      <DeleteDialog
        open={deleteDialogOpen}
        onOpenChange={setDeleteDialogOpen}
        onConfirm={confirmDeleteExpense}
        title="Delete this expense?"
        description={
          expense
            ? `"${expense.name || expense.description || "Untitled Expense"}" will be permanently removed. This action cannot be undone.`
            : "This expense will be permanently removed. This action cannot be undone."
        }
        confirmText="Delete expense"
      />
      <div className="flex h-full min-h-0 flex-col bg-white">
        <ExpenseDetailTabs
          activeTab={activeTab as ExpenseDetailTabId}
          onChange={(nextTab) => {
            setActiveTab(nextTab);
            router.replace(
              {
                pathname: router.pathname,
                query: { ...router.query, tab: nextTab },
              },
              undefined,
              { shallow: true },
            );
          }}
          expenseId={String(expense.id)}
          workspaceId={workspaceId}
          invoiceCount={
            Array.isArray(expense.invoices) ? expense.invoices.length : 0
          }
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
            <ExpenseRecordSidebar
              expense={expense}
              workspaceId={workspaceId}
              workspaceCurrency={workspaceCurrency}
              canEdit={Boolean(
                permisssions.canEdit && eventExpensesPermissions.canEdit,
              )}
              onExpenseUpdate={setExpense}
              canReview={
                !isIndividualPlan &&
                Boolean(
                  permisssions.canEdit && eventExpensesPermissions.canEdit,
                ) &&
                (expense.status === "draft" || expense.status === "pending")
              }
              onApprove={isIndividualPlan ? undefined : handleApprove}
              onReject={isIndividualPlan ? undefined : handleReject}
            />
          ) : null}

          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className={recordDetailTabContentClass(activeTab)}>
              {activeTab === "overview" && (
                <ExpenseDetailOverview
                  expense={expense}
                  currency={workspaceCurrency}
                  workspaceId={workspaceId}
                  canEdit={Boolean(
                    permisssions.canEdit && eventExpensesPermissions.canEdit,
                  )}
                />
              )}

              {activeTab === "invoices" && (
                <InvoicesTab
                  expense={expense}
                  workspaceId={workspaceId}
                  isEdit={false}
                  onInvoiceAdded={(inv) =>
                    setExpense((prev: any) => ({
                      ...prev,
                      invoices: [...(prev.invoices ?? []), inv],
                    }))
                  }
                  onInvoiceRemoved={(invoiceId) =>
                    setExpense((prev: any) => ({
                      ...prev,
                      invoices: (prev.invoices ?? []).filter(
                        (i: any) => i.id !== invoiceId,
                      ),
                    }))
                  }
                  onOcrComplete={(result) => {
                    stashExpenseOcrHandoff(String(expense.id), result);
                    router.push(
                      workspacePath(workspaceId, `/expenses/${expense.id}/edit`),
                    );
                  }}
                />
              )}

              {activeTab === "activity" && (
                <ExpenseActivityLog
                  expenseId={expense.id}
                  workspaceId={workspaceId}
                />
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

ExpenseDetailPage.getLayout = function getLayout(page: React.ReactNode) {
  return <MainLayout>{page}</MainLayout>;
};
