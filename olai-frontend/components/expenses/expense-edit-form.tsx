// @ts-nocheck
"use client";

import React, { useState, useEffect, useMemo } from "react";
import apiClient from "@/lib/apiClient";
import expenseService from "@/lib/expenseService";
import { listEventActivations } from "@/lib/eventActivationsService";
import useSWR from "swr";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NumberInput } from "@/components/ui/number-input";
import { Textarea } from "@/components/ui/textarea";
import { DatePickerWithRange } from "@/components/ui/date-picker-with-range";
import {
  formatPickerDate,
  parsePickerDate,
} from "@/components/ui/date-picker";
import type { DateRange } from "react-day-picker";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import ExpenseCategoryForm from "@/components/expenses/ExpenseCategoryForm";
import CurrencySelect from "@/components/expenses/CurrencySelect";
import ExpenseExchangeRateFields from "@/components/expenses/ExpenseExchangeRateFields";
import { formatMoney } from "@/lib/formatMoney";
import {
  FileText,
  ExternalLink,
  Loader2,
  Plus,
  X,
  ZoomIn,
  ZoomOut,
  RotateCw,
  Maximize2,
  UploadCloud,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "react-hot-toast";
import { UnsavedChangesDialog } from "@/components/ui/unsaved-changes-dialog";
import {
  useFormPagePersistence,
  useRegisterFormSaveHandler,
  type FormNavigationGuardApi,
} from "@/hooks/useFormPagePersistence";
import { buildFormDraftKey, loadFormDraft } from "@/lib/formDraftStorage";

/** Parse a raw amount string (with currency symbols, European decimals, etc.) */
function parseAmount(raw: string): number {
  if (!raw) return 0;
  let s = raw.trim();
  let neg = false;
  if (s.startsWith("(") && s.endsWith(")")) {
    neg = true;
    s = s.slice(1, -1);
  }
  if (s.startsWith("-")) {
    neg = true;
    s = s.slice(1);
  }
  s = s
    .replace(/[^\d., ]/g, "")
    .replace(/\s/g, "")
    .trim();
  if (!s) return 0;
  const dotIdx = s.lastIndexOf(".");
  const commaIdx = s.lastIndexOf(",");
  if (dotIdx > commaIdx) s = s.replace(/,/g, "");
  else if (commaIdx > dotIdx) s = s.replace(/\./g, "").replace(",", ".");
  else if (s.includes(",")) {
    const [, frac] = s.split(",");
    s = frac?.length === 3 ? s.replace(",", "") : s.replace(",", ".");
  }
  const val = parseFloat(s);
  return isNaN(val) ? 0 : neg ? -val : val;
}

/**
 * Convert a completed OCR result into new expense items to append.
 * Mirrors the logic in new.tsx's mapLineItem / ocrResultToDefaults.
 */
function ocrToNewItems(ocr: any): any[] {
  if (!Array.isArray(ocr?.line_items) || !ocr.line_items.length) return [];
  return ocr.line_items
    .map((li: any) => {
      const rawName = (
        li.ITEM ||
        li.PRODUCT_CODE ||
        li.DESCRIPTION ||
        li.EXPENSE_ROW_LABEL ||
        ""
      ).trim();
      const name = rawName
        .replace(/\s*\n\s*/g, " ")
        .replace(/\s{2,}/g, " ")
        .trim();
      const qty = parseAmount(li.QUANTITY || "");
      const unitPrice = parseAmount(li.UNIT_PRICE || "");
      const price = parseAmount(li.PRICE || "");
      const other = parseAmount(li.OTHER || "");
      let baseAmount: number;
      if (unitPrice > 0)
        baseAmount =
          qty > 1 ? parseFloat((qty * unitPrice).toFixed(2)) : unitPrice;
      else if (price > 0) baseAmount = price;
      else baseAmount = other;
      const taxes = Array.isArray(li._taxes)
        ? li._taxes
          .filter((t: any) => t.name)
          .map((t: any) => {
            const rate = t.rate != null ? Number(t.rate) : null;
            return {
              name: String(t.name),
              rate: rate != null ? String(rate) : "",
              amount:
                rate != null && baseAmount > 0
                  ? parseFloat(((baseAmount * rate) / 100).toFixed(2))
                  : undefined,
            };
          })
          .filter((t: any) => t.rate || t.amount)
        : [];
      return {
        name,
        amount: baseAmount > 0 ? String(baseAmount) : "",
        category: "",
        description: "",
        taxes,
      };
    })
    .filter((it: any) => it.name || it.amount);
}

export function SavedInvoiceModal({
  invoice,
  onClose,
}: {
  invoice: any;
  onClose: () => void;
}) {
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const isPdf = invoice.file_type === "pdf";
  const url = invoice.file_url;

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="relative bg-white rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        style={{ width: "min(90vw, 900px)", height: "min(92vh, 760px)" }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3 border-b border-gray-100 shrink-0">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-gray-800">
              {invoice.invoice_number
                ? `Invoice #${invoice.invoice_number}`
                : invoice.vendor_name || "Invoice"}
            </p>
            <p className="text-[10px] text-gray-400">
              {invoice.file_type?.toUpperCase()} ·{" "}
              {invoice.file_size
                ? `${(invoice.file_size / 1024).toFixed(0)} KB`
                : ""}
            </p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {!isPdf && (
              <>
                <button
                  onClick={() => setZoom((z) => Math.max(0.25, z - 0.25))}
                  className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-400 hover:text-gray-600"
                >
                  <ZoomOut className="w-4 h-4" />
                </button>
                <span className="text-xs text-gray-400 w-10 text-center">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  onClick={() => setZoom((z) => Math.min(4, z + 0.25))}
                  className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-400 hover:text-gray-600"
                >
                  <ZoomIn className="w-4 h-4" />
                </button>
                <button
                  onClick={() => setRotation((r) => (r + 90) % 360)}
                  className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-400 hover:text-gray-600"
                >
                  <RotateCw className="w-4 h-4" />
                </button>
              </>
            )}
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-400 hover:text-gray-600"
              title="Open in new tab"
            >
              <Maximize2 className="w-4 h-4" />
            </a>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-red-50 text-gray-400 hover:text-red-500 ml-1"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Preview */}
        <div className="flex-1 overflow-auto bg-gray-50 flex items-start justify-center p-4 min-h-0">
          {isPdf ? (
            <iframe
              src={url}
              className="w-full h-full border-0 rounded-lg"
              title="Invoice PDF"
              style={{ minHeight: "600px" }}
            />
          ) : (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={url}
              alt="Invoice"
              className="rounded-lg shadow object-contain transition-transform duration-200"
              style={{
                transform: `scale(${zoom}) rotate(${rotation}deg)`,
                transformOrigin: "top center",
                maxWidth: "100%",
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Invoice preview panel (saved + upload more) ─────────────────────────────

export function InvoicePreviewPanel({
  invoices,
  workspaceId,
  expenseId,
  onInvoiceAdded,
  onInvoiceRemoved,
  onOcrComplete,
}: {
  invoices: any[];
  workspaceId: string;
  expenseId: string;
  onInvoiceAdded: (inv: any) => void;
  onInvoiceRemoved?: (invoiceId: string) => void;
  onOcrComplete?: (result: any) => void;
}) {
  const [modalInvoice, setModalInvoice] = useState<any | null>(null);
  const [previewInvoice, setPreviewInvoice] = useState<any>(
    invoices[0] ?? null,
  );
  const [uploading, setUploading] = useState(false);
  const [scanningLabel, setScanningLabel] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const handleRemoveInvoice = async (inv: any) => {
    if (
      !window.confirm(
        `Remove invoice "${inv.invoice_number || inv.vendor_name || "this invoice"}"? The file will be permanently deleted.`,
      )
    )
      return;
    setRemovingId(inv.id);
    try {
      await expenseService.deleteInvoice(workspaceId, inv.id);
      if (previewInvoice?.id === inv.id) setPreviewInvoice(null);
      if (modalInvoice?.id === inv.id) setModalInvoice(null);
      onInvoiceRemoved?.(inv.id);
      toast.success("Invoice removed");
    } catch (err: any) {
      toast.error(err?.message || "Failed to remove invoice");
    } finally {
      setRemovingId(null);
    }
  };

  // Keep previewInvoice in sync when invoices list changes
  useEffect(() => {
    if (!previewInvoice && invoices.length > 0) setPreviewInvoice(invoices[0]);
  }, [invoices]);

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
        // 1. Upload to S3 + create invoice record
        const invoice = await expenseService.uploadInvoice(
          workspaceId,
          file,
          () => { },
        );

        // 2. Link invoice to this expense via PATCH
        await expenseService.updateExpense(workspaceId, expenseId, {
          invoice_ids: [...invoices.map((i: any) => i.id), invoice.id],
        });

        // 3. Notify parent to add thumbnail immediately
        onInvoiceAdded({ ...invoice });
        toast.success(`${file.name} uploaded — scanning…`);

        // 4. Poll OCR in background; merge result into form when done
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
              toast.success(`${file.name} scanned — data merged into form`);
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
    // Reset input so same file can be re-selected
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  if (!invoices?.length && !uploading) {
    return (
      <div className="flex h-full flex-col">
        <div className="flex shrink-0 items-center justify-between border-b border-gray-100 px-5 py-3">
          <h2 className="text-sm font-semibold text-gray-900">Invoice</h2>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs text-gray-600 hover:bg-gray-100"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
          >
            <Plus className="mr-1 h-3 w-3" /> Add
          </Button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,image/*"
          multiple
          className="hidden"
          onChange={(e) => handleAddFiles(e.target.files)}
        />

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading}
          className="mx-4 mt-4 mb-8 flex flex-1 flex-col items-center justify-center rounded-md border border-dashed border-gray-200 bg-gray-50/60 px-6 py-8 text-center transition-colors hover:border-gray-300 hover:bg-gray-50 disabled:opacity-50"
        >
          <UploadCloud className="mb-2 h-5 w-5 text-gray-400" />
          <p className="text-sm font-medium text-gray-700">Drop PDF or image</p>
          <p className="mt-0.5 text-xs text-gray-400">PDF, PNG, JPG · 10 MB</p>
        </button>
      </div>
    );
  }

  const activePreview = previewInvoice ?? invoices[0];

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between border-b border-gray-100 px-5 py-3">
        <h2 className="text-sm font-semibold text-gray-900">
          {invoices.length === 1
            ? "Invoice"
            : `Invoices (${invoices.length})`}
        </h2>
        <div className="flex flex-col items-end gap-1">
          {scanningLabel && (
            <span className="flex items-center gap-1 text-[10px] text-blue-500 font-medium">
              <Loader2 className="w-3 h-3 animate-spin" /> {scanningLabel}
            </span>
          )}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs text-gray-600 hover:bg-gray-100"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
          >
            {uploading ? (
              <>
                <Loader2 className="mr-1 h-3 w-3 animate-spin" /> Uploading…
              </>
            ) : (
              <>
                <Plus className="mr-1 h-3 w-3" /> Add
              </>
            )}
          </Button>
        </div>
      </div>

      {/* Hidden file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,image/*"
        multiple
        className="hidden"
        onChange={(e) => handleAddFiles(e.target.files)}
      />

      {/* Thumbnail strip */}
      <div className="px-4 pt-4 pb-2 shrink-0">
        <div className="flex flex-wrap gap-3">
          {invoices.map((inv) => {
            const isPdf = inv.file_type === "pdf";
            const isActive = activePreview?.id === inv.id;
            return (
              <div
                key={inv.id}
                className="relative group flex flex-col items-center gap-1.5"
              >
                <button
                  type="button"
                  onClick={() => {
                    setPreviewInvoice(inv);
                    setModalInvoice(inv);
                  }}
                  className={cn(
                    "w-16 h-20 rounded-xl border-2 flex flex-col items-center justify-center overflow-hidden transition-all hover:shadow-md",
                    isActive
                      ? "border-orange-400 shadow-sm"
                      : "border-gray-200 bg-gray-50 hover:border-orange-300",
                  )}
                  title="Click to preview"
                >
                  {isPdf ? (
                    <div className="flex flex-col items-center gap-1 p-2">
                      <FileText className="w-7 h-7 text-red-400" />
                      <span className="text-[9px] font-bold text-red-400 uppercase tracking-wide">
                        PDF
                      </span>
                    </div>
                  ) : (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={inv.file_url}
                      alt="Invoice"
                      className="w-full h-full object-cover"
                    />
                  )}
                </button>
                <p className="text-[9px] text-gray-500 truncate max-w-[64px] text-center">
                  {inv.invoice_number
                    ? `#${inv.invoice_number}`
                    : inv.vendor_name || "Invoice"}
                </p>
                {/* Open in new tab on hover */}
                <a
                  href={inv.file_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="absolute -top-1.5 -right-1.5 hidden group-hover:flex w-5 h-5 bg-gray-700 rounded-full items-center justify-center shadow"
                  title="Open in new tab"
                  onClick={(e) => e.stopPropagation()}
                >
                  <ExternalLink className="w-2.5 h-2.5 text-white" />
                </a>
                {/* Remove invoice */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleRemoveInvoice(inv);
                  }}
                  disabled={removingId === inv.id}
                  className="absolute -bottom-1.5 -right-1.5 hidden group-hover:flex w-5 h-5 bg-red-500 hover:bg-red-600 rounded-full items-center justify-center shadow transition-colors disabled:opacity-50"
                  title="Remove invoice"
                >
                  {removingId === inv.id ? (
                    <Loader2 className="w-2.5 h-2.5 text-white animate-spin" />
                  ) : (
                    <X className="w-2.5 h-2.5 text-white" />
                  )}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Full preview of selected invoice */}
      {activePreview && (
        <div className="flex-1 overflow-hidden bg-gray-50 min-h-0 mx-4 mb-20 rounded-xl border border-gray-200">
          {activePreview.file_type === "pdf" ? (
            <iframe
              src={activePreview.file_url}
              className="w-full h-full border-0"
              title="Invoice PDF"
            />
          ) : (
            <div className="flex items-center justify-center h-full p-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={activePreview.file_url}
                alt="Invoice"
                className="max-w-full max-h-full object-contain rounded-lg"
              />
            </div>
          )}
        </div>
      )}

      {/* Modal */}
      {modalInvoice && (
        <SavedInvoiceModal
          invoice={modalInvoice}
          onClose={() => setModalInvoice(null)}
        />
      )}
    </div>
  );
}

// ─── Edit form ────────────────────────────────────────────────────────────────

function expenseToFormData(expense: any) {
  return {
    name: expense.name ?? "",
    description: expense.description ?? "",
    event: expense.event || "none",
    activation: expense.activation || "",
    category: expense.category || "",
    amount: String(expense.amount ?? ""),
    currency: expense.currency || "",
    spent_from: expense.spent_from || "",
    spent_to: expense.spent_to || "",
    taxes: (expense.taxes || []).map((t: any) => ({
      name: String(t.name ?? ""),
      rate: String(t.rate ?? ""),
    })),
    items: (expense.items || []).map((it: any) => ({
      id: it.id,
      name: it.name || "",
      category: it.category || "",
      amount: String(it.amount || ""),
      description: it.description || "",
      taxes: (it.taxes || []).map((t: any) => ({
        name: String(t.name ?? ""),
        rate: String(t.rate ?? ""),
      })),
    })),
  };
}

// ─── Edit expense form ───────────────────────────────────────────────────────

export const EDIT_EXPENSE_FORM_ID = "edit-expense-form";

export function EditExpenseForm({
  workspaceId,
  expense,
  onSuccess,
  onSavingChange,
  ocrToMerge,
  navigationGuardRef,
}: {
  workspaceId: string;
  expense: any;
  onSuccess: (updated: any) => void;
  onSavingChange?: (saving: boolean) => void;
  ocrToMerge?: any;
  /** Imperative handle for Cancel / post-save navigation — ref only, no setState. */
  navigationGuardRef?: React.MutableRefObject<FormNavigationGuardApi | null>;
}) {
  const [saving, setSaving] = useState(false);
  const [categorySheetOpen, setCatOpen] = useState(false);
  const [formData, setFormData] = useState(() => expenseToFormData(expense));
  const [baseline, setBaseline] = useState(null);
  const [exchangeRate, setExchangeRate] = useState<number | null>(
    expense.exchange_rate != null
      ? parseFloat(String(expense.exchange_rate))
      : null,
  );
  const [manualOverride, setManualOverride] = useState(
    Boolean(expense.manual_exchange_rate),
  );
  const [rateSource, setRateSource] = useState<string | null>(
    expense.manual_exchange_rate ? "manual" : null,
  );
  const [manualRequired, setManualRequired] = useState(false);

  useEffect(() => {
    setFormData(expenseToFormData(expense));
    setExchangeRate(
      expense.exchange_rate != null
        ? parseFloat(String(expense.exchange_rate))
        : null,
    );
    setManualOverride(Boolean(expense.manual_exchange_rate));
    setRateSource(expense.manual_exchange_rate ? "manual" : null);
  }, [expense.id]);

  // When a new invoice is scanned, merge its items/taxes/amount into the form
  const prevOcrRef = React.useRef<any>(null);
  useEffect(() => {
    if (!ocrToMerge || ocrToMerge === prevOcrRef.current) return;
    prevOcrRef.current = ocrToMerge;
    const newItems = ocrToNewItems(ocrToMerge);
    if (!newItems.length) return;
    setFormData((prev: any) => {
      const existingAmount = parseAmount(prev.amount) || 0;
      const newAmount = parseAmount(String(ocrToMerge.total_amount ?? "")) || 0;
      const combined = (existingAmount + newAmount).toFixed(2);
      return {
        ...prev,
        amount: combined,
        items: [...(prev.items || []), ...newItems],
      };
    });
  }, [ocrToMerge]);

  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceCurrency = userData?.active_workspace?.currency || "USD";

  const { data: eventsData } = useSWR(
    workspaceId ? `events-${workspaceId}` : null,
    () => apiClient.get(`/v1/${workspaceId}/events/`),
  );
  const { data: categoriesData, mutate: mutateCategories } = useSWR(
    workspaceId ? `expense-categories-${workspaceId}` : null,
    () => expenseService.getCategories(workspaceId),
  );

  const selectedEventId =
    formData.event && formData.event !== "none" ? formData.event : null;
  const { data: activationsData } = useSWR(
    workspaceId && selectedEventId
      ? ["expense-edit-activations", workspaceId, selectedEventId]
      : null,
    () => listEventActivations(workspaceId, selectedEventId),
  );

  const events = Array.isArray(eventsData)
    ? eventsData
    : (eventsData?.results ?? []);
  const activations = Array.isArray(activationsData) ? activationsData : [];
  const categories = Array.isArray(categoriesData)
    ? categoriesData
    : (categoriesData?.results ?? categoriesData ?? []);

  useEffect(() => {
    if (!workspaceId || !expense?.id) return;

    setBaseline(null);

    const key = buildFormDraftKey(workspaceId, "expense", String(expense.id));
    const draft = loadFormDraft(key);
    if (draft?.data) {
      setFormData(draft.data);
      setBaseline(JSON.parse(JSON.stringify(draft.data)));
      toast.success("Restored unsaved draft");
      return;
    }

    // Defer baseline so OCR merge / controlled inputs can settle first.
    const timer = window.setTimeout(() => {
      setFormData((current) => {
        setBaseline(JSON.parse(JSON.stringify(current)));
        return current;
      });
    }, 50);
    return () => window.clearTimeout(timer);
  }, [workspaceId, expense?.id]);

  // Arm the nav guard only after baseline is stable — avoids a false-dirty
  // abort on first paint that desyncs Next's router from the address bar.
  const [guardArmed, setGuardArmed] = useState(false);
  useEffect(() => {
    if (baseline == null) {
      setGuardArmed(false);
      return;
    }
    const timer = window.setTimeout(() => setGuardArmed(true), 200);
    return () => window.clearTimeout(timer);
  }, [baseline]);

  const persistence = useFormPagePersistence({
    workspaceId,
    formType: "expense",
    entityId: String(expense.id),
    formData,
    baseline,
    ready: baseline !== null,
    enableDraft: true,
    enableGuard: guardArmed,
  });

  // Keep parent Cancel/Save navigation in sync without setState (which breaks
  // Next.js client transitions when done from an effect).
  if (navigationGuardRef) {
    navigationGuardRef.current = {
      isDirty: persistence.isDirty,
      clearDraft: persistence.clearDraft,
      requestLeave: persistence.requestLeave,
      navigateAfterSave: persistence.navigateAfterSave,
      guard: persistence.guard,
    };
  }

  useEffect(() => {
    return () => {
      if (navigationGuardRef) navigationGuardRef.current = null;
    };
  }, [navigationGuardRef]);

  const set = (field: string, value: any) =>
    setFormData((p) => ({ ...p, [field]: value }));

  const expensePeriodRange = useMemo<DateRange | undefined>(() => {
    const from = parsePickerDate(formData.spent_from);
    const to = parsePickerDate(formData.spent_to);
    if (!from && !to) return undefined;
    return { from, to: to ?? from };
  }, [formData.spent_from, formData.spent_to]);

  const handleExpensePeriodChange = (range: DateRange | undefined) => {
    const from = formatPickerDate(range?.from);
    const to = formatPickerDate(range?.to ?? range?.from);
    setFormData((prev) => ({
      ...prev,
      spent_from: from,
      spent_to: to || from,
    }));
  };

  const calcTax = (base: number, taxes: any[]) =>
    taxes.reduce((a, t) => a + (base * (parseFloat(t.rate) || 0)) / 100, 0);

  const handleSubmit = async (
    e?: { preventDefault?: () => void },
    options?: { skipNavigation?: boolean },
  ): Promise<boolean> => {
    e?.preventDefault?.();
    if (!formData.name?.trim()) {
      toast.error("Enter a name");
      return false;
    }
    const amount = parseFloat(formData.amount);
    if (isNaN(amount) || amount < 0) {
      toast.error("Enter a valid amount");
      return false;
    }
    if (
      formData.spent_from &&
      formData.spent_to &&
      formData.spent_from > formData.spent_to
    ) {
      toast.error("'From' date must be before 'To' date");
      return false;
    }

    const base = parseFloat(formData.amount) || 0;
    const taxes = formData.taxes.map((t: any) => {
      const rate = parseFloat(t.rate) || 0;
      return { name: t.name.trim(), rate, amount: (base * rate) / 100 };
    });
    const tax_amount = taxes.reduce((a: number, t: any) => a + t.amount, 0);

    setSaving(true);
    onSavingChange?.(true);
    try {
      const payload: any = {
        name: formData.name.trim(),
        description: (formData.description || "").trim(),
        event: formData.event === "none" ? null : formData.event || null,
        activation:
          formData.event === "none" || !formData.event
            ? null
            : formData.activation || null,
        category: formData.category || null,
        amount: base,
        currency: formData.currency || workspaceCurrency,
        spent_from: formData.spent_from || null,
        spent_to: formData.spent_to || null,
        ...((formData.currency || workspaceCurrency).toUpperCase() !==
          workspaceCurrency.toUpperCase()
          ? {
            exchange_rate: exchangeRate,
            manual_exchange_rate: manualOverride,
          }
          : {}),
        taxes,
        tax_amount,
        items: formData.items.map((it: any) => {
          const itBase = parseFloat(it.amount) || 0;
          const itTaxes = (it.taxes || []).map((t: any) => {
            const r = parseFloat(t.rate) || 0;
            return { name: t.name.trim(), rate: r, amount: (itBase * r) / 100 };
          });
          return {
            ...(it.id ? { id: it.id } : {}),
            name: it.name.trim(),
            category: it.category || null,
            amount: itBase,
            description: it.description?.trim() || "",
            taxes: itTaxes,
            tax_amount: itTaxes.reduce((a: number, t: any) => a + t.amount, 0),
          };
        }),
      };
      const updated = await expenseService.updateExpense(
        workspaceId,
        expense.id,
        payload,
      );
      if (expense.status === "approved" && updated?.status === "draft") {
        toast.success(
          "Expense updated — set to draft; approve again when ready",
        );
      } else {
        toast.success("Expense updated");
      }
      persistence.clearDraft();
      const nextForm = expenseToFormData(updated);
      setFormData(nextForm);
      setBaseline(JSON.parse(JSON.stringify(nextForm)));
      if (!options?.skipNavigation) {
        onSuccess(updated);
      }
      return true;
    } catch (err: any) {
      const data = err?.response?.data || err?.data;
      if (data && typeof data === "object" && !Array.isArray(data)) {
        const msgs = Object.entries(data).map(
          ([f, l]) => `${f}: ${Array.isArray(l) ? l.join(" ") : l}`,
        );
        if (msgs.length) {
          toast.error(msgs.join(" "));
          return false;
        }
      }
      toast.error(err?.message || "Failed to update expense");
      return false;
    } finally {
      setSaving(false);
      onSavingChange?.(false);
    }
  };

  useRegisterFormSaveHandler(persistence.guard.registerSaveHandler, async () => {
    // Save only — leave navigation to the guard (pending sidebar/back target).
    return handleSubmit(undefined, { skipNavigation: true });
  });

  const cur = formData.currency || workspaceCurrency;

  return (
    <>
    <form
      id={EDIT_EXPENSE_FORM_ID}
      onSubmit={handleSubmit}
      className="mb-10 space-y-5"
    >
      {/* Name */}
      <div className="space-y-1.5">
        <Label htmlFor="edit-name">
          Name <span className="text-red-500">*</span>
        </Label>
        <Input
          id="edit-name"
          placeholder="e.g. Catering, Venue rental"
          value={formData.name}
          onChange={(e) => set("name", e.target.value)}
        />
      </div>

      {/* Event */}
      <div className="space-y-1.5">
        <Label>Event</Label>
        <Select
          value={formData.event || "none"}
          onValueChange={(v) => {
            set("event", v);
            set("activation", "");
          }}
        >
          <SelectTrigger>
            <SelectValue placeholder="Select event" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">No event (General expense)</SelectItem>
            {events.map((ev: any) => (
              <SelectItem key={ev.id} value={ev.id}>
                {ev.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {selectedEventId ? (
        <div className="space-y-1.5">
          <Label>Activity</Label>
          <Select
            value={formData.activation || "none"}
            onValueChange={(v) => set("activation", v === "none" ? "" : v)}
          >
            <SelectTrigger>
              <SelectValue placeholder="Select activity" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">No activity</SelectItem>
              {activations.map((row: any) => (
                <SelectItem key={row.id} value={row.id}>
                  {row.name}
                  {row.touchpoint_type_name
                    ? ` · ${row.touchpoint_type_name}`
                    : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : null}

      {/* Amount + Currency */}
      <div className="grid grid-cols-3 gap-3">
        <div className="col-span-2 space-y-1.5">
          <Label htmlFor="edit-amount">
            Amount <span className="text-red-500">*</span>
          </Label>
          <NumberInput
            id="edit-amount"
            min={0}
            step="0.01"
            placeholder="0.00"
            value={formData.amount}
            onChange={(e) => set("amount", e.target.value)}
            onWheel={(e) => e.currentTarget.blur()}
          />
        </div>
        <div className="space-y-1.5">
          <Label>Currency</Label>
          <CurrencySelect
            workspaceId={workspaceId}
            value={cur}
            onChange={(code) => {
              set("currency", code);
              setManualOverride(false);
            }}
          />
        </div>
      </div>

      <ExpenseExchangeRateFields
        workspaceId={workspaceId}
        currency={cur}
        baseCurrency={workspaceCurrency}
        amount={formData.amount}
        exchangeRate={exchangeRate}
        onExchangeRateChange={setExchangeRate}
        manualOverride={manualOverride}
        onManualOverrideChange={setManualOverride}
        rateSource={rateSource}
        onRateSourceChange={setRateSource}
        manualRequired={manualRequired}
        onManualRequiredChange={setManualRequired}
      />

      {/* Taxes */}
      <div className="space-y-3 pt-2 border-t border-gray-100">
        <div className="flex items-center justify-between">
          <Label className="text-sm font-semibold">Taxes</Label>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs text-primary hover:bg-primary/10 gap-1"
            onClick={() =>
              set("taxes", [...formData.taxes, { name: "", rate: "" }])
            }
          >
            <Plus className="h-3 w-3" /> Add Tax
          </Button>
        </div>
        {formData.taxes.map((tax: any, idx: number) => (
          <div key={idx} className="flex gap-3 items-end">
            <div className="flex-1 space-y-1">
              <Label className="text-[10px] uppercase text-muted-foreground">
                Tax Name
              </Label>
              <Input
                className="h-8 text-sm"
                placeholder="e.g. GST, VAT"
                value={tax.name}
                onChange={(e) => {
                  const value = e.target.value;

                  if (/^[A-Za-z\s&-]*$/.test(value)) {
                    const t = [...formData.taxes];
                    t[idx].name = e.target.value;
                    set("taxes", t);
                  }
                }}
              />
            </div>
            <div className="w-24 space-y-1">
              <Label className="text-[10px] uppercase text-muted-foreground">
                Rate (%)
              </Label>
              <NumberInput
                min={0}
                step="0.01"
                className="h-8 text-sm"
                placeholder="0"
                value={tax.rate}
                onChange={(e) => {
                  const value = e.target.value;

                  if (value === "") {
                    const t = [...formData.taxes];
                    t[idx].rate = "";
                    set("taxes", t);
                    return;
                  }

                  const num = Number(value);

                  if (num < 0 || num > 100) return;
                  const t = [...formData.taxes];
                  t[idx].rate = e.target.value;
                  set("taxes", t);
                }}
              />
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-red-400 hover:text-red-600 hover:bg-red-50"
              onClick={() =>
                set(
                  "taxes",
                  formData.taxes.filter((_: any, i: number) => i !== idx),
                )
              }
            >
              <span className="text-lg leading-none">×</span>
            </Button>
          </div>
        ))}
        {formData.taxes.length > 0 && (
          <div className="p-2 bg-orange-50 rounded text-right text-xs font-medium text-orange-800">
            Tax: {formatMoney(
              calcTax(parseFloat(formData.amount) || 0, formData.taxes),
              cur,
            )}
          </div>
        )}
      </div>

      {formData.taxes.length > 0 && (
        <div className="p-4 bg-gray-100 rounded-xl flex justify-between items-center">
          <span className="text-sm text-gray-600">Total (inc. tax)</span>
          <span className="text-xl font-bold text-gray-900">
            {formatMoney(
              (parseFloat(formData.amount) || 0) +
              calcTax(parseFloat(formData.amount) || 0, formData.taxes),
              cur,
            )}
          </span>
        </div>
      )}

      {/* Category */}
      {formData.items.length === 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label>Category</Label>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs text-primary hover:bg-primary/10"
              onClick={() => setCatOpen(true)}
            >
              <Plus className="h-3 w-3 mr-1" /> New
            </Button>
          </div>
          <Select
            value={formData.category || "none"}
            onValueChange={(v) => set("category", v === "none" ? "" : v)}
          >
            <SelectTrigger>
              <SelectValue placeholder="Select category" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">No category</SelectItem>
              {categories.map((cat: any) => (
                <SelectItem key={cat.id} value={cat.id}>
                  <span
                    className="inline-block w-2 h-2 rounded-full mr-2"
                    style={{ backgroundColor: cat.color || "#6B7280" }}
                  />
                  {cat.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {/* Line items */}
      <div className="space-y-3 pt-2 border-t border-gray-100">
        <div className="flex items-center justify-between">
          <Label className="text-sm font-semibold">
            Expense Items{" "}
            <span className="text-xs text-muted-foreground font-normal">
              (split)
            </span>
          </Label>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs text-primary hover:bg-primary/10 gap-1"
            onClick={() =>
              setFormData((p) => ({
                ...p,
                items: [
                  ...p.items,
                  {
                    name: "",
                    category: "",
                    amount: "",
                    description: "",
                    taxes: [],
                  },
                ],
              }))
            }
          >
            <Plus className="h-3 w-3" /> Add Item
          </Button>
        </div>

        {formData.items.length > 0 ? (
          <div className="space-y-3">
            {formData.items.map((item: any, idx: number) => (
              <div
                key={idx}
                className="p-3 bg-gray-50 rounded-lg border border-gray-200 relative group"
              >
                <div className="grid grid-cols-2 gap-3 mb-2">
                  <div className="space-y-1">
                    <Label className="text-[10px] uppercase text-muted-foreground">
                      Item Name
                    </Label>
                    <Input
                      className="h-8 text-sm"
                      placeholder="Description"
                      value={item.name}
                      onChange={(e) => {
                        const items = [...formData.items];
                        items[idx].name = e.target.value;
                        set("items", items);
                      }}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10px] uppercase text-muted-foreground">
                      Amount
                    </Label>
                    <NumberInput
                      min={0}
                      step="0.01"
                      className="h-8 text-sm"
                      placeholder="0.00"
                      value={item.amount}
                      onChange={(e) => {
                        const items = [...formData.items];
                        items[idx].amount = e.target.value;
                        const total = items.reduce(
                          (a: number, it: any) =>
                            a + (parseFloat(it.amount) || 0),
                          0,
                        );
                        setFormData((p) => ({
                          ...p,
                          items,
                          amount: String(total),
                        }));
                      }}
                    />
                  </div>
                </div>
                <div className="space-y-1 mb-2">
                  <Label className="text-[10px] uppercase text-muted-foreground">
                    Category
                  </Label>
                  <Select
                    value={item.category || "none"}
                    onValueChange={(v) => {
                      const items = [...formData.items];
                      items[idx].category = v === "none" ? "" : v;
                      set("items", items);
                    }}
                  >
                    <SelectTrigger className="h-8 text-sm bg-white">
                      <SelectValue placeholder="Select category" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">No category</SelectItem>
                      {categories.map((cat: any) => (
                        <SelectItem key={cat.id} value={cat.id}>
                          <span
                            className="inline-block w-2 h-2 rounded-full mr-2"
                            style={{ backgroundColor: cat.color || "#6B7280" }}
                          />
                          {cat.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Item taxes */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] uppercase text-muted-foreground font-semibold">
                      Item Taxes
                    </span>
                    <button
                      type="button"
                      className="text-[10px] text-primary hover:underline"
                      onClick={() => {
                        const items = [...formData.items];
                        items[idx].taxes = [
                          ...(items[idx].taxes || []),
                          { name: "", rate: "" },
                        ];
                        set("items", items);
                      }}
                    >
                      + Add Tax
                    </button>
                  </div>
                  {(item.taxes || []).map((t: any, tIdx: number) => {
                    const base = parseFloat(item.amount) || 0;
                    const rate = parseFloat(t.rate) || 0;
                    const taxAmt =
                      base > 0 && rate > 0 ? (base * rate) / 100 : null;
                    return (
                      <div key={tIdx} className="flex gap-2 items-center">
                        <Input
                          className="h-7 text-[10px]"
                          placeholder="Tax Name"
                          value={t.name}
                          onChange={(e) => {
                            const items = [...formData.items];
                            items[idx].taxes[tIdx].name = e.target.value;
                            set("items", items);
                          }}
                        />
                        <NumberInput
                          min={0}
                          step="0.01"
                          className="h-7 w-16 text-[10px]"
                          placeholder="%"
                          value={t.rate}
                          onChange={(e) => {
                            const items = [...formData.items];
                            items[idx].taxes[tIdx].rate = e.target.value;
                            set("items", items);
                          }}
                        />
                        {taxAmt !== null && (
                          <span className="text-[10px] text-primary font-medium whitespace-nowrap">
                            = {taxAmt.toFixed(2)}
                          </span>
                        )}
                        <button
                          type="button"
                          className="text-red-400 hover:text-red-600 ml-auto"
                          onClick={() => {
                            const items = [...formData.items];
                            items[idx].taxes = items[idx].taxes.filter(
                              (_: any, i: number) => i !== tIdx,
                            );
                            set("items", items);
                          }}
                        >
                          ×
                        </button>
                      </div>
                    );
                  })}
                  {(item.taxes || []).length > 0 &&
                    (parseFloat(item.amount) || 0) > 0 && (
                      <div className="text-right text-[10px] font-semibold text-orange-800 bg-orange-50 rounded px-2 py-1">
                        Item total:{" "}
                        {(
                          (parseFloat(item.amount) || 0) +
                          calcTax(
                            parseFloat(item.amount) || 0,
                            item.taxes || [],
                          )
                        ).toFixed(2)}
                      </div>
                    )}
                </div>

                <button
                  type="button"
                  className="absolute -top-2 -right-2 w-5 h-5 bg-red-100 text-red-600 rounded-full flex items-center justify-center hover:bg-red-200 opacity-0 group-hover:opacity-100 transition-opacity border border-red-200 shadow-sm text-xs font-bold"
                  onClick={async () => {
                    // If item is saved in DB, delete it there first
                    if (item.id) {
                      try {
                        await expenseService.deleteExpenseItem(
                          workspaceId,
                          expense.id,
                          item.id,
                        );
                      } catch {
                        toast.error("Failed to delete item");
                        return;
                      }
                    }
                    const items = formData.items.filter(
                      (_: any, i: number) => i !== idx,
                    );
                    const total = items.reduce(
                      (a: number, it: any) => a + (parseFloat(it.amount) || 0),
                      0,
                    );
                    setFormData((p) => ({
                      ...p,
                      items,
                      amount: String(total || p.amount),
                    }));
                  }}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        ) : null}
      </div>

      {/* Date range */}
      <div className="space-y-1.5">
        <Label htmlFor="edit-expense-period">Expense period</Label>
        <DatePickerWithRange
          id="edit-expense-period"
          value={expensePeriodRange}
          onChange={handleExpensePeriodChange}
          placeholder="Select dates"
          numberOfMonths={1}
          variant="form"
          popoverModal={false}
        />
      </div>

      {/* Notes */}
      <div className="space-y-1.5">
        <Label htmlFor="edit-desc">Notes</Label>
        <Textarea
          id="edit-desc"
          className="min-h-[72px] resize-none"
          placeholder="Notes"
          value={formData.description}
          onChange={(e) => set("description", e.target.value)}
        />
      </div>
    </form>
      <ExpenseCategoryForm
        open={categorySheetOpen}
        onOpenChange={setCatOpen}
        workspaceId={workspaceId}
        onSuccess={(created) => {
          mutateCategories?.();
          if (created?.id) set("category", created.id);
        }}
      />
      <UnsavedChangesDialog
        open={persistence.guard.dialog.open}
        onOpenChange={persistence.guard.dialog.onOpenChange}
        onStay={persistence.guard.dialog.onStay}
        onDiscard={persistence.guard.dialog.onDiscard}
        onSave={persistence.guard.dialog.onSave}
        saving={persistence.guard.dialog.saving}
      />
    </>
  );
}
