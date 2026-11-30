// @ts-nocheck
"use client";

import { useState, useCallback, useEffect, useMemo, type ReactNode, useRef } from "react";
import { useRouter } from "next/router";
import MainLayout from "@/components/main-layout";
import apiClient from "@/lib/apiClient";
import expenseService from "@/lib/expenseService";
import { listEventActivations } from "@/lib/eventActivationsService";
import useSWR from "swr";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NumberInput } from "@/components/ui/number-input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  formatPickerDate,
  parsePickerDate,
} from "@/components/ui/date-picker";
import { DatePickerWithRange } from "@/components/ui/date-picker-with-range";
import type { DateRange } from "react-day-picker";
import {
  ExpenseFormSection,
  ExpenseFormSectionWrapper,
  ExpenseFormShell,
  EXPENSE_FORM_LABEL_CLASS,
  expenseFormInputClass,
} from "@/components/expenses/expense-form-ui";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import ExpenseCategoryForm from "@/components/expenses/ExpenseCategoryForm";
import CurrencySelect from "@/components/expenses/CurrencySelect";
import { UnknownWorkspaceCurrencyWarning } from "@/components/expenses/UnknownWorkspaceCurrencyWarning";
import ExpenseExchangeRateFields from "@/components/expenses/ExpenseExchangeRateFields";
import { isWorkspaceCurrencyEnabled } from "@/lib/workspaceCurrencyCodes";
import { formatMoney } from "@/lib/formatMoney";
import {
  UploadCloud,
  X,
  File,
  FileText,
  ScanSearch,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Plus,
  ZoomIn,
  ZoomOut,
  RotateCw,
  Maximize2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { workspacePath } from "@/lib/workspacePath";
import { toast } from "react-hot-toast";
import { UnsavedChangesDialog } from "@/components/ui/unsaved-changes-dialog";
import {
  useFormPagePersistence,
  useRegisterFormSaveHandler,
  type FormNavigationGuardApi,
} from "@/hooks/useFormPagePersistence";
import { buildFormDraftKey, loadFormDraft } from "@/lib/formDraftStorage";

// ─── OCR helpers ─────────────────────────────────────────────────────────────

/**
 * Currency symbol → ISO code map (multi-char entries must come first in
 * iteration order so A$/C$/S$ are matched before plain $).
 */
const CURRENCY_SYMBOLS: [string, string][] = [
  ["A$", "AUD"],
  ["C$", "CAD"],
  ["S$", "SGD"],
  ["HK$", "HKD"],
  ["R$", "BRL"],
  ["₹", "INR"],
  ["€", "EUR"],
  ["£", "GBP"],
  ["¥", "JPY"],
  ["₩", "KRW"],
  ["₺", "TRY"],
  ["₴", "UAH"],
  ["$", "USD"],
];

const ISO_CURRENCY_CODES = new Set([
  "USD",
  "EUR",
  "GBP",
  "JPY",
  "INR",
  "AUD",
  "CAD",
  "SGD",
  "HKD",
  "CHF",
  "CNY",
  "KRW",
  "MXN",
  "BRL",
  "SEK",
  "NOK",
  "DKK",
  "NZD",
  "ZAR",
  "AED",
  "SAR",
  "MYR",
  "THB",
  "IDR",
  "PHP",
  "PKR",
  "BDT",
  "TRY",
  "RUB",
  "PLN",
  "CZK",
  "HUF",
  "ILS",
  "CLP",
  "COP",
  "PEN",
]);

/**
 * Parse a raw amount string (possibly with currency symbols, thousands
 * separators, European decimal format) into a number.
 * Returns 0 on failure — callers should treat 0 as "no value".
 */
function parseAmount(raw: string): number {
  if (!raw) return 0;
  let s = raw.trim();

  // Parentheses / leading minus → negative
  let neg = false;
  if (s.startsWith("(") && s.endsWith(")")) {
    neg = true;
    s = s.slice(1, -1);
  }
  if (s.startsWith("-")) {
    neg = true;
    s = s.slice(1);
  }

  // Strip everything except digits, dot, comma, space
  s = s
    .replace(/[^\d., ]/g, "")
    .replace(/\s/g, "")
    .trim();
  if (!s) return 0;

  const dotIdx = s.lastIndexOf(".");
  const commaIdx = s.lastIndexOf(",");

  if (dotIdx > commaIdx) {
    // Dot is decimal separator → commas are thousands
    s = s.replace(/,/g, "");
  } else if (commaIdx > dotIdx) {
    // Comma is decimal separator → dots are thousands
    s = s.replace(/\./g, "").replace(",", ".");
  } else if (s.includes(",")) {
    // Only commas: "1,234" (thousands) vs "1,23" (European decimal)
    const [, frac] = s.split(",");
    s = frac?.length === 3 ? s.replace(",", "") : s.replace(",", ".");
  } else if (s.includes(".")) {
    // Only dots: "1.234" could be European thousands or normal decimal
    const [, frac] = s.split(".");
    if (frac?.length === 3 && !s.includes(",")) {
      // Likely European integer thousands: "1.234" → 1234
      s = s.replace(".", "");
    }
    // else normal decimal: "4.24" → leave as-is
  }

  const val = parseFloat(s);
  return isNaN(val) ? 0 : neg ? -val : val;
}

/** Detect ISO currency code from any string containing a symbol or ISO code. */
function detectCurrency(text: string): string {
  if (!text) return "";
  for (const [sym, code] of CURRENCY_SYMBOLS) {
    if (text.includes(sym)) return code;
  }
  const m = text.match(/\b([A-Z]{3})\b/);
  return m && ISO_CURRENCY_CODES.has(m[1]) ? m[1] : "";
}

/**
 * Scan multiple strings for a currency code, returning the first found.
 * Tries all provided strings in order.
 */
function detectCurrencyFromList(candidates: string[]): string {
  for (const c of candidates) {
    const found = detectCurrency(c);
    if (found) return found;
  }
  return "";
}

/**
 * Map a single Textract line item dict to the expense form's item shape.
 *
 * Field semantics vary by invoice type:
 *
 *   Amazon/India:
 *     UNIT_PRICE = pre-tax base price   ← use as expense amount
 *     PRICE      = after-tax line total ← use for total computation
 *     _taxes     = [{name,rate,amount}] parsed from EXPENSE_ROW by backend
 *
 *   B2B / Professional:
 *     UNIT_PRICE = price per unit
 *     QUANTITY   = units
 *     PRICE      = UNIT_PRICE × QUANTITY  (pre-tax subtotal)
 *     Tax only in summary fields
 *
 *   Retail receipts:
 *     ITEM + PRICE only (no UNIT_PRICE / QUANTITY)
 *     Tax only in summary fields
 */
function mapLineItem(li: any) {
  // ── Name ──────────────────────────────────────────────────────────────────
  // Take the first non-empty name field; clean up multi-line OCR text
  const rawName = (
    li.ITEM ||
    li.PRODUCT_CODE ||
    li.DESCRIPTION ||
    li.EXPENSE_ROW_LABEL ||
    ""
  ).trim();
  // Collapse newlines and extra whitespace from multi-line OCR reads
  const name = rawName
    .replace(/\s*\n\s*/g, " ")
    .replace(/\s{2,}/g, " ")
    .trim();

  // ── Base amount (pre-tax) ─────────────────────────────────────────────────
  // Priority: UNIT_PRICE → PRICE → OTHER
  // If QUANTITY × UNIT_PRICE is available, use the computed line subtotal
  // (backend already sets PRICE = qty × unit_price when PRICE was absent).
  const qty = parseAmount(li.QUANTITY || "");
  const unitPrice = parseAmount(li.UNIT_PRICE || "");
  const price = parseAmount(li.PRICE || "");
  const other = parseAmount(li.OTHER || "");

  let baseAmount: number;
  if (unitPrice > 0) {
    // If quantity > 1, the line subtotal is qty × unit_price
    baseAmount = qty > 1 ? parseFloat((qty * unitPrice).toFixed(2)) : unitPrice;
  } else if (price > 0) {
    // No UNIT_PRICE — use PRICE directly (could be pre- or post-tax)
    baseAmount = price;
  } else {
    baseAmount = other;
  }

  // ── Taxes ─────────────────────────────────────────────────────────────────
  // Backend attaches _taxes parsed from EXPENSE_ROW text.
  // Re-derive the tax amount from the rate × baseAmount for consistency.
  const taxes = Array.isArray(li._taxes)
    ? li._taxes
      .filter((t: any) => t.name)
      .map((t: any) => {
        const rate = t.rate != null ? Number(t.rate) : null;
        const computedAmt =
          rate != null && baseAmount > 0
            ? parseFloat(((baseAmount * rate) / 100).toFixed(2))
            : parseAmount(String(t.amount || ""));
        return {
          name: String(t.name),
          rate: rate != null ? String(rate) : "",
          amount: computedAmt > 0 ? computedAmt : undefined,
        };
      })
      .filter((t: any) => t.rate || t.amount)
    : [];

  // ── Description ───────────────────────────────────────────────────────────
  const descParts: string[] = [];
  if (qty > 0 && unitPrice > 0) {
    descParts.push(`Qty: ${qty} @ ${li.UNIT_PRICE} each`);
  } else if (qty > 0) {
    descParts.push(`Qty: ${qty}`);
  }
  if (li.PRODUCT_CODE && li.ITEM) {
    descParts.push(`Code: ${li.PRODUCT_CODE}`);
  }
  const description = descParts.join(" | ");

  return {
    name,
    amount: baseAmount > 0 ? String(baseAmount) : "",
    category: "",
    description,
    taxes,
  };
}

function ocrResultToDefaults(ocr: any) {
  if (!ocr) return {};
  const d: Record<string, any> = {};

  if (ocr.vendor_name) d.name = ocr.vendor_name;
  if (ocr.invoice_date) {
    d.spent_from = ocr.invoice_date;
    d.spent_to = ocr.invoice_date;
  }
  if (ocr.invoice_number) d.description = `Invoice #${ocr.invoice_number}`;

  // ── Line items ─────────────────────────────────────────────────────────────
  const items: any[] = [];
  if (Array.isArray(ocr.line_items) && ocr.line_items.length > 0) {
    for (const li of ocr.line_items) {
      const mapped = mapLineItem(li);
      if (mapped.name || mapped.amount) items.push(mapped);
    }
  }
  if (items.length > 0) d.items = items;

  // ── Currency ───────────────────────────────────────────────────────────────
  // Priority: OCR summary field → summary amount strings → line item amounts
  let currency = ocr.currency || "";
  if (!currency) {
    // Scan summary-level amount strings the backend returns
    currency = detectCurrencyFromList([
      String(ocr.total_amount || ""),
      String(ocr.tax_amount || ""),
    ]);
  }
  if (!currency && Array.isArray(ocr.line_items)) {
    const amountStrings: string[] = [];
    for (const li of ocr.line_items) {
      for (const k of ["PRICE", "UNIT_PRICE", "OTHER", "EXPENSE_ROW"]) {
        if (li[k]) amountStrings.push(li[k]);
      }
    }
    currency = detectCurrencyFromList(amountStrings);
  }
  if (currency) d.currency = currency;

  // ── Total amount ───────────────────────────────────────────────────────────
  // Use OCR summary if available; otherwise sum the after-tax PRICE per line.
  if (ocr.total_amount) {
    const v = parseAmount(String(ocr.total_amount));
    if (v > 0) d.amount = v.toFixed(2);
  }
  if (!d.amount && Array.isArray(ocr.line_items) && ocr.line_items.length > 0) {
    let total = 0;
    for (const li of ocr.line_items) {
      // PRICE is the after-tax line total on Amazon; fall back to UNIT_PRICE
      total += parseAmount(li.PRICE || li.UNIT_PRICE || "");
    }
    if (total > 0) d.amount = total.toFixed(2);
  }

  // ── Top-level taxes (summary-only invoices like US receipts) ──────────────
  // When the invoice has no per-line taxes but has a summary tax amount,
  // attach it as a top-level tax entry so the form shows it.
  const hasLineTaxes = items.some((it: any) => it.taxes?.length > 0);
  if (!hasLineTaxes && ocr.tax_amount) {
    const taxVal = parseAmount(String(ocr.tax_amount));
    const baseVal = parseAmount(d.amount || "0");
    if (taxVal > 0 && baseVal > 0) {
      const rate = parseFloat(((taxVal / (baseVal - taxVal)) * 100).toFixed(2));
      d.taxes = [{ name: "Tax", rate: String(rate), amount: taxVal }];
    }
  }

  return d;
}

function mergeOcrResults(results: any[]): Record<string, any> {
  if (!results?.length) return {};
  if (results.length === 1) return ocrResultToDefaults(results[0]);

  const allItems: any[] = [];
  let totalAmount = 0;
  const currencies: string[] = [];
  const dates: string[] = [];
  const names: string[] = [];
  const descriptions: string[] = [];
  const topTaxMap: Record<string, { name: string; rate: string; amount: number }> = {};

  for (const ocr of results) {
    const d = ocrResultToDefaults(ocr);
    if (d.items?.length) allItems.push(...d.items);
    if (d.amount) totalAmount += parseAmount(String(d.amount));
    if (d.currency) currencies.push(d.currency);
    if (d.spent_from) dates.push(d.spent_from);
    if (d.spent_to) dates.push(d.spent_to);
    if (d.name) names.push(d.name);
    if (d.description) descriptions.push(d.description);
    for (const t of d.taxes ?? []) {
      const key = `${t.name}-${t.rate}`;
      if (!topTaxMap[key]) topTaxMap[key] = { ...t, amount: 0 };
      topTaxMap[key].amount += parseAmount(String(t.amount ?? 0));
    }
  }

  const merged: Record<string, any> = {};
  if (allItems.length) merged.items = allItems;
  if (totalAmount > 0) merged.amount = totalAmount.toFixed(2);
  merged.currency = currencies[0] ?? "";
  if (dates.length) {
    dates.sort();
    merged.spent_from = dates[0];
    merged.spent_to = dates[dates.length - 1];
  }
  merged.name =
    names.length === 1 ? names[0] : names.length > 1 ? "Multiple vendors" : "";
  merged.description = descriptions.map((d) => d.trim()).join("; ");
  const topTaxes = Object.values(topTaxMap).filter((t) => t.amount > 0 || t.rate);
  if (topTaxes.length) merged.taxes = topTaxes;

  return merged;
}

function getBlankForm(defaults: Record<string, any> = {}) {
  return {
    name: defaults.name ?? "",
    description: defaults.description ?? "",
    event: defaults.event ?? "none",
    activation: defaults.activation ?? "",
    category: "",
    amount: defaults.amount ?? "",
    // Use invoice currency if extracted; leave blank so the useEffect can
    // fill in the workspace default when no invoice currency was detected.
    currency: defaults.currency ?? "",
    spent_from: defaults.spent_from ?? "",
    spent_to: defaults.spent_to ?? "",
    items: defaults.items ?? [],
    // Top-level taxes come from summary-only invoices (US receipts etc.)
    taxes: defaults.taxes ?? [],
  };
}

// ─── Invoice modal viewer ─────────────────────────────────────────────────────

function InvoiceModal({
  entry,
  onClose,
}: {
  entry: InvoiceEntry;
  onClose: () => void;
}) {
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);

  // Close on Escape
  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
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
        {/* Modal header */}
        <div className="flex items-center justify-between px-5 py-3 border-b border-gray-100 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 bg-gray-100 rounded-lg flex items-center justify-center shrink-0">
              {entry.isPdf
                ? <FileText className="w-4 h-4 text-red-500" />
                : <File className="w-4 h-4 text-blue-500" />}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-gray-800 truncate">{entry.file.name}</p>
              <p className="text-[10px] text-gray-400">
                {entry.phase === "done" ? "Extracted" : entry.phase === "scanning" ? "Scanning…" : entry.phase === "uploading" ? "Uploading…" : "Ready"}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {!entry.isPdf && (
              <>
                <button onClick={() => setZoom(z => Math.max(0.25, z - 0.25))} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-400 hover:text-gray-600" title="Zoom out"><ZoomOut className="w-4 h-4" /></button>
                <span className="text-xs text-gray-400 w-10 text-center">{Math.round(zoom * 100)}%</span>
                <button onClick={() => setZoom(z => Math.min(4, z + 0.25))} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-400 hover:text-gray-600" title="Zoom in"><ZoomIn className="w-4 h-4" /></button>
                <button onClick={() => setRotation(r => (r + 90) % 360)} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-400 hover:text-gray-600" title="Rotate"><RotateCw className="w-4 h-4" /></button>
              </>
            )}
            <button onClick={() => window.open(entry.previewUrl, "_blank")} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-400 hover:text-gray-600" title="Open in new tab"><Maximize2 className="w-4 h-4" /></button>
            <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-red-50 text-gray-400 hover:text-red-500 ml-1" title="Close"><X className="w-4 h-4" /></button>
          </div>
        </div>

        {/* Preview */}
        <div className="flex-1 overflow-auto bg-gray-50 flex items-start justify-center p-4 min-h-0">
          {entry.isPdf ? (
            <iframe src={entry.previewUrl} className="w-full h-full border-0 rounded-lg" title="Invoice PDF" style={{ minHeight: "600px" }} />
          ) : (
            <img
              src={entry.previewUrl}
              alt="Invoice"
              className="rounded-lg shadow object-contain transition-transform duration-200"
              style={{ transform: `scale(${zoom}) rotate(${rotation}deg)`, transformOrigin: "top center", maxWidth: "100%" }}
            />
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Invoice thumbnail card ───────────────────────────────────────────────────

function InvoiceThumbnail({
  entry,
  onOpen,
  onRemove,
  onAnalyze,
  anyBusy,
}: {
  entry: InvoiceEntry;
  onOpen: () => void;
  onRemove: () => void;
  onAnalyze: () => void;
  anyBusy: boolean;
}) {
  const statusIcon = () => {
    if (entry.phase === "done") return <CheckCircle2 className="w-3.5 h-3.5 text-green-500" />;
    if (entry.phase === "uploading" || entry.phase === "scanning") return <Loader2 className="w-3.5 h-3.5 text-primary animate-spin" />;
    if (entry.phase === "error") return <AlertCircle className="w-3.5 h-3.5 text-red-500" />;
    return null;
  };

  return (
    <div className="relative group flex flex-col items-center gap-1.5">
      {/* Thumbnail box */}
      <button
        type="button"
        onClick={onOpen}
        className={cn(
          "w-16 h-20 rounded-xl border-2 flex flex-col items-center justify-center overflow-hidden transition-all shadow-sm hover:shadow-md",
          entry.phase === "done"
            ? "border-green-300 bg-green-50"
            : entry.phase === "error"
              ? "border-red-300 bg-red-50"
              : entry.phase === "uploading" || entry.phase === "scanning"
                ? "border-orange-300 bg-orange-50"
                : "border-gray-200 bg-gray-50 hover:border-orange-300",
        )}
        title="Click to preview"
      >
        {entry.isPdf ? (
          <div className="flex flex-col items-center gap-1 p-2">
            <FileText className="w-7 h-7 text-red-400" />
            <span className="text-[9px] font-bold text-red-400 uppercase tracking-wide">PDF</span>
          </div>
        ) : (
          <img
            src={entry.previewUrl}
            alt={entry.file.name}
            className="w-full h-full object-cover"
          />
        )}

        {/* Status overlay */}
        {(entry.phase === "uploading" || entry.phase === "scanning") && (
          <div className="absolute inset-0 rounded-xl bg-white/70 flex items-center justify-center">
            <Loader2 className="w-5 h-5 text-primary animate-spin" />
          </div>
        )}
      </button>

      {/* Status badge */}
      <div className="flex items-center gap-1">
        {statusIcon()}
        <span className="text-[9px] text-gray-500 truncate max-w-[60px]">
          {entry.phase === "done" ? "Done" : entry.phase === "uploading" ? `${entry.progress}%` : entry.phase === "scanning" ? "Scanning" : entry.phase === "error" ? "Error" : "Ready"}
        </span>
      </div>

      {/* Hover actions */}
      <div className="absolute -top-1.5 -right-1.5 hidden group-hover:flex items-center gap-0.5">
        {(entry.phase === "idle" || entry.phase === "error") && !anyBusy && (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onAnalyze(); }}
            className="w-5 h-5 bg-primary rounded-full flex items-center justify-center shadow hover:bg-primary/90"
            title="Analyze"
          >
            <ScanSearch className="w-2.5 h-2.5 text-white" />
          </button>
        )}
        {!anyBusy && (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onRemove(); }}
            className="w-5 h-5 bg-red-500 rounded-full flex items-center justify-center shadow hover:bg-red-600"
            title="Remove"
          >
            <X className="w-2.5 h-2.5 text-white" />
          </button>
        )}
      </div>
    </div>
  );
}

// ─── Invoice panel (multi-file) ───────────────────────────────────────────────

type UploadPhase = "idle" | "uploading" | "scanning" | "done" | "error";

interface InvoiceEntry {
  key: string;
  file: File;
  previewUrl: string;
  isPdf: boolean;
  phase: UploadPhase;
  progress: number;
  invoiceId?: string;
}

function InvoicePanel({
  workspaceId,
  onInvoiceCreated,
  onOcrComplete,
  onRemove,
  embedded = false,
}: {
  workspaceId: string;
  onInvoiceCreated: (id: string) => void;
  onOcrComplete: (result: any) => void;
  onRemove: (invoiceId?: string) => void;
  /** Card-style panel for single-column layout (bounded height, no full-viewport stretch). */
  embedded?: boolean;
}) {
  const [entries, setEntries] = useState<InvoiceEntry[]>([]);
  const [dragActive, setDragActive] = useState(false);
  const [modalEntry, setModalEntry] = useState<InvoiceEntry | null>(null);

  const anyBusy = entries.some(e => e.phase === "uploading" || e.phase === "scanning");
  const allDone = entries.length > 0 && entries.every(e => e.phase === "done" || e.phase === "error");

  const formatSize = (b: number) => {
    if (b === 0) return "0 B";
    const k = 1024, s = ["B", "KB", "MB"];
    const i = Math.floor(Math.log(b) / Math.log(k));
    return `${parseFloat((b / Math.pow(k, i)).toFixed(1))} ${s[i]}`;
  };

  const addFiles = useCallback((files: File[]) => {
    const valid = files.filter(f => {
      if (!f.type.startsWith("image/") && f.type !== "application/pdf") {
        toast.error(`${f.name}: only PDF or image files allowed`); return false;
      }
      if (f.size > 10 * 1024 * 1024) {
        toast.error(`${f.name}: exceeds 10 MB limit`); return false;
      }
      return true;
    });
    if (!valid.length) return;
    const newEntries: InvoiceEntry[] = valid.map(f => ({
      key: `${Date.now()}-${Math.random()}`,
      file: f,
      previewUrl: URL.createObjectURL(f),
      isPdf: f.type === "application/pdf",
      phase: "idle",
      progress: 0,
    }));
    setEntries(prev => [...prev, ...newEntries]);
  }, []);

  const handleDrag = useCallback((e: React.DragEvent) => {
    e.preventDefault(); e.stopPropagation();
    setDragActive(e.type === "dragenter" || e.type === "dragover");
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault(); e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files?.length) addFiles(Array.from(e.dataTransfer.files));
  }, [addFiles]);

  const removeEntry = (key: string) => {
    setEntries(prev => {
      const entry = prev.find(e => e.key === key);
      if (entry) {
        URL.revokeObjectURL(entry.previewUrl);
        if (entry.invoiceId) onRemove(entry.invoiceId);
      }
      return prev.filter(e => e.key !== key);
    });
    if (modalEntry?.key === key) setModalEntry(null);
  };

  const analyzeEntry = async (key: string) => {
    const entry = entries.find(e => e.key === key);
    if (!entry || !workspaceId) return;

    const update = (patch: Partial<InvoiceEntry>) =>
      setEntries(prev => prev.map(e => e.key === key ? { ...e, ...patch } : e));

    update({ phase: "uploading", progress: 0 });
    try {
      const invoice = await expenseService.uploadInvoice(workspaceId, entry.file, (p) => update({ progress: p }));
      update({ phase: "scanning", invoiceId: invoice.id });
      onInvoiceCreated(invoice.id);

      const result = await expenseService.pollInvoiceOcr(workspaceId, invoice.id, {
        intervalMs: 3000,
        maxAttempts: 20,
        onStatusChange: () => { },
      });

      update({ phase: "done" });
      if (result.ocr_status === "failed") {
        toast.error(`OCR failed for ${entry.file.name} — fill manually.`);
      } else {
        toast.success(`${entry.file.name} scanned! Data merged into form.`);
      }
      onOcrComplete({ ...invoice, ...result });
    } catch (err: any) {
      update({ phase: "error" });
      toast.error(err?.message || `Failed to process ${entry.file.name}`);
    }
  };

  const analyzeAll = () => {
    entries.filter(e => e.phase === "idle" || e.phase === "error").forEach(e => analyzeEntry(e.key));
  };

  const pendingCount = entries.filter(e => e.phase === "idle" || e.phase === "error").length;

  return (
    <div className="flex flex-col">
      {!embedded ? (
        <div className="flex shrink-0 items-center justify-between border-b border-gray-100 px-5 py-3">
          <h2 className="text-sm font-semibold text-gray-900">Invoices</h2>
          {entries.length > 0 ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs text-gray-600 hover:bg-gray-100"
              onClick={() => document.getElementById("invoice-multi-input")?.click()}
            >
              <Plus className="mr-1 h-3 w-3" /> Add more
            </Button>
          ) : null}
        </div>
      ) : null}

      <input
        id="invoice-multi-input"
        type="file"
        accept=".pdf,image/*"
        multiple
        className="hidden"
        onChange={(e) => e.target.files && addFiles(Array.from(e.target.files))}
      />

      <div
        className={cn(
          "flex min-h-0 flex-col overflow-hidden",
          embedded ? "max-h-[min(420px,55vh)]" : "flex-1",
        )}
      >
        {entries.length === 0 ? (
          <div
            className={cn(
              "flex cursor-pointer flex-col items-center justify-center rounded-md border border-dashed px-4 py-8 text-center transition-colors",
              dragActive
                ? "border-primary bg-primary/5"
                : "border-gray-200 bg-gray-50/60 hover:border-gray-300 hover:bg-gray-50",
            )}
            onDragEnter={handleDrag}
            onDragLeave={handleDrag}
            onDragOver={handleDrag}
            onDrop={handleDrop}
            onClick={() => document.getElementById("invoice-multi-input")?.click()}
          >
            <UploadCloud className="mb-2 h-5 w-5 text-gray-400" />
            <p className="text-sm font-medium text-gray-700">Drop invoices here</p>
            <p className="mt-0.5 text-xs text-gray-400">PDF, PNG, JPG · 10 MB</p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-3 h-8"
              onClick={(e) => {
                e.stopPropagation();
                document.getElementById("invoice-multi-input")?.click();
              }}
            >
              Browse files
            </Button>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col gap-3">
            <div
              className={cn(
                "flex flex-wrap gap-2 rounded-md border border-dashed p-2.5 transition-colors",
                dragActive
                  ? "border-primary bg-primary/5"
                  : "border-gray-200 bg-gray-50/60",
              )}
              onDragEnter={handleDrag}
              onDragLeave={handleDrag}
              onDragOver={handleDrag}
              onDrop={handleDrop}
            >
              {entries.map((entry) => (
                <InvoiceThumbnail
                  key={entry.key}
                  entry={entry}
                  onOpen={() => setModalEntry(entry)}
                  onRemove={() => removeEntry(entry.key)}
                  onAnalyze={() => analyzeEntry(entry.key)}
                  anyBusy={anyBusy}
                />
              ))}
              <button
                type="button"
                onClick={() => document.getElementById("invoice-multi-input")?.click()}
                className="flex h-20 w-16 flex-col items-center justify-center gap-1 rounded-md border border-dashed border-gray-300 text-gray-400 transition-colors hover:border-gray-400 hover:text-gray-600"
              >
                <Plus className="h-4 w-4" />
                <span className="text-[10px] font-medium">Add</span>
              </button>
            </div>

            <div className="min-h-0 flex-1 space-y-2 overflow-y-auto">
              {entries.map((entry) => (
                <div
                  key={entry.key}
                  className="flex items-center gap-3 rounded-md border border-gray-200 bg-white px-2.5 py-2"
                >
                  <button
                    type="button"
                    onClick={() => setModalEntry(entry)}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-gray-100 transition-colors hover:bg-gray-200"
                    title="Preview"
                  >
                    {entry.isPdf
                      ? <FileText className="h-4 w-4 text-red-500" />
                      : <File className="h-4 w-4 text-blue-500" />}
                  </button>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-gray-800">{entry.file.name}</p>
                    <p className="text-xs text-gray-400">{formatSize(entry.file.size)}</p>
                    {entry.phase === "uploading" && (
                      <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-gray-100">
                        <div className="h-full rounded-full bg-primary transition-all duration-300" style={{ width: `${entry.progress}%` }} />
                      </div>
                    )}
                  </div>
                  <div className="shrink-0">
                    {entry.phase === "done" && <CheckCircle2 className="h-4 w-4 text-green-500" />}
                    {(entry.phase === "uploading" || entry.phase === "scanning") && <Loader2 className="h-4 w-4 animate-spin text-primary" />}
                    {entry.phase === "error" && <AlertCircle className="h-4 w-4 text-red-500" />}
                    {entry.phase === "idle" && <div className="h-4 w-4 rounded-full border-2 border-gray-300" />}
                  </div>
                  {!anyBusy && (
                    <div className="flex shrink-0 items-center gap-1">
                      {(entry.phase === "idle" || entry.phase === "error") && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-7 px-2 text-xs"
                          onClick={() => analyzeEntry(entry.key)}
                        >
                          {entry.phase === "error" ? "Retry" : "Scan"}
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-gray-400 hover:bg-red-50 hover:text-red-500"
                        onClick={() => removeEntry(entry.key)}
                      >
                        <X className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="shrink-0">
              {pendingCount > 0 && !anyBusy && (
                <Button type="button" onClick={analyzeAll} className="h-9 w-full gap-2">
                  <ScanSearch className="h-4 w-4" />
                  Scan {pendingCount} invoice{pendingCount > 1 ? "s" : ""}
                </Button>
              )}
              {anyBusy && (
                <div className="flex items-center gap-2 rounded-md border border-gray-200 bg-gray-50 px-3 py-2">
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-primary" />
                  <p className="text-xs font-medium text-gray-600">Scanning…</p>
                </div>
              )}
              {allDone && !anyBusy && (
                <div className="flex items-center gap-2 rounded-md border border-gray-200 bg-gray-50 px-3 py-2">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-green-500" />
                  <p className="text-xs font-medium text-gray-600">Scanned</p>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Modal viewer */}
      {modalEntry && (
        <InvoiceModal entry={modalEntry} onClose={() => setModalEntry(null)} />
      )}
    </div>
  );
}

// ─── Expense form ────────────────────────────────────────────────────────────

function NewExpenseForm({
  workspaceId,
  defaults,
  invoiceIds,
  invoiceSection,
  onSuccess,
  onSavingChange,
  navigationGuardRef,
}: {
  workspaceId: string;
  defaults: Record<string, any>;
  invoiceIds?: string[];
  invoiceSection?: ReactNode;
  onSuccess: (expense: any) => void;
  onSavingChange?: (saving: boolean) => void;
  /** Imperative handle for Cancel / post-save navigation — ref only, no setState. */
  navigationGuardRef?: React.MutableRefObject<FormNavigationGuardApi | null>;
}) {
  const [saving, setSaving] = useState(false);
  const [categorySheetOpen, setCategorySheetOpen] = useState(false);
  const [formData, setFormData] = useState(() => getBlankForm(defaults));
  const [baseline, setBaseline] = useState(null);
  const baselineInitRef = useRef(false);
  const [exchangeRate, setExchangeRate] = useState<number | null>(null);
  const [manualOverride, setManualOverride] = useState(false);
  const [rateSource, setRateSource] = useState<string | null>(null);
  const [manualRequired, setManualRequired] = useState(false);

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
  const { data: currenciesData } = useSWR(
    workspaceId ? `workspace-currencies-${workspaceId}` : null,
    () => apiClient.getWorkspaceCurrencies(workspaceId),
  );

  const selectedEventId =
    formData.event && formData.event !== "none" ? formData.event : null;
  const { data: activationsData } = useSWR(
    workspaceId && selectedEventId
      ? ["expense-new-activations", workspaceId, selectedEventId]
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
  const currencyNotEnabled = !isWorkspaceCurrencyEnabled(
    currenciesData,
    formData.currency,
  );
  const warnedUnknownCurrencyRef = useRef("");

  // Re-populate form when OCR defaults arrive.
  // Preserve the invoice currency if Textract detected one; fall back to
  // workspace currency only when none was found.
  useEffect(() => {
    if (Object.keys(defaults).length > 0) {
      setFormData(
        getBlankForm({
          ...defaults,
          currency: defaults.currency || workspaceCurrency,
        }),
      );
    }
  }, [JSON.stringify(defaults), workspaceCurrency]);

  // Warn once when OCR fills a currency that is not enabled on the workspace.
  useEffect(() => {
    const code = (defaults.currency || "").toUpperCase();
    if (!code || !currenciesData) return;
    if (isWorkspaceCurrencyEnabled(currenciesData, code)) return;
    if (warnedUnknownCurrencyRef.current === code) return;
    warnedUnknownCurrencyRef.current = code;
    toast.error(
      `${code} is not enabled in this workspace. Add it under Settings → Currencies before saving.`,
      { duration: 6000 },
    );
  }, [defaults.currency, currenciesData]);

  // Default currency only when none is set (preserve OCR-detected currency).
  useEffect(() => {
    setFormData((p) => ({
      ...p,
      currency: p.currency || workspaceCurrency,
    }));
  }, [workspaceCurrency]);

  // When user selects an event, apply its default expense currency.
  useEffect(() => {
    if (!formData.event || formData.event === "none") return;
    const ev = events.find((e: any) => String(e.id) === String(formData.event));
    if (ev?.default_expense_currency) {
      setFormData((p) => ({
        ...p,
        currency: ev.default_expense_currency,
      }));
      setManualOverride(false);
    }
  }, [formData.event, events]);

  useEffect(() => {
    if (!workspaceId || baselineInitRef.current) return;
    baselineInitRef.current = true;

    const key = buildFormDraftKey(workspaceId, "expense", "new");
    const draft = loadFormDraft(key);
    if (draft?.data) {
      setFormData(draft.data);
      setBaseline(JSON.parse(JSON.stringify(draft.data)));
      toast.success("Restored unsaved draft");
      return;
    }

    window.requestAnimationFrame(() => {
      setFormData((current) => {
        setBaseline(JSON.parse(JSON.stringify(current)));
        return current;
      });
    });
  }, [workspaceId]);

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
    entityId: "new",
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
      toast.error("Enter a name for this expense");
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
    if (currencyNotEnabled) {
      const code = (formData.currency || "").toUpperCase();
      toast.error(
        `${code} is not enabled in this workspace. Add it under Settings → Currencies first.`,
      );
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
        currency: formData.currency,
        spent_from: formData.spent_from || null,
        spent_to: formData.spent_to || null,
        ...(formData.currency?.toUpperCase() !== workspaceCurrency.toUpperCase()
          ? {
            exchange_rate: exchangeRate,
            manual_exchange_rate: manualOverride,
          }
          : {}),
        taxes,
        tax_amount,
        // OCR-extracted expenses start as pending (ready for approval)
        status: invoiceIds?.length ? "pending" : "draft",
        // Link all uploaded invoices to this expense
        invoice_ids: invoiceIds?.length ? invoiceIds : undefined,
        items: formData.items.map((it: any) => {
          const itBase = parseFloat(it.amount) || 0;
          const itTaxes = (it.taxes || []).map((t: any) => {
            const r = parseFloat(t.rate) || 0;
            return { name: t.name.trim(), rate: r, amount: (itBase * r) / 100 };
          });
          return {
            name: it.name.trim(),
            category: it.category || null,
            amount: itBase,
            description: it.description?.trim() || "",
            taxes: itTaxes,
            tax_amount: itTaxes.reduce((a: number, t: any) => a + t.amount, 0),
          };
        }),
      };
      const expense = await expenseService.createExpense(workspaceId, payload);
      persistence.clearDraft();
      toast.success("Expense saved");
      setBaseline(JSON.parse(JSON.stringify(formData)));
      if (!options?.skipNavigation) {
        onSuccess(expense);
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
      toast.error(err?.message || "Failed to save expense");
      return false;
    } finally {
      setSaving(false);
      onSavingChange?.(false);
    }
  };

  useRegisterFormSaveHandler(persistence.guard.registerSaveHandler, async () => {
    return handleSubmit(undefined, { skipNavigation: true });
  });

  return (
    <>
    <form id="expense-form-inner" onSubmit={handleSubmit} className="space-y-6">
      <ExpenseFormSectionWrapper id={0}>
        <ExpenseFormSection title="Expense details">
          <div>
            <label htmlFor="exp-name" className={EXPENSE_FORM_LABEL_CLASS}>
              Name <span className="text-red-500">*</span>
            </label>
            <Input
              id="exp-name"
              className={expenseFormInputClass()}
              placeholder="e.g. Catering, Venue rental"
              value={formData.name}
              onChange={(e) => set("name", e.target.value)}
            />
          </div>

          <div>
            <label className={EXPENSE_FORM_LABEL_CLASS}>
              Event
            </label>
            <Select
              value={formData.event || "none"}
              onValueChange={(v) => {
                set("event", v);
                set("activation", "");
              }}
            >
              <SelectTrigger className="h-9 rounded-md border-gray-200">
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
            <div>
              <label className={EXPENSE_FORM_LABEL_CLASS}>
                Activity
              </label>
              <Select
                value={formData.activation || "none"}
                onValueChange={(v) => set("activation", v === "none" ? "" : v)}
              >
                <SelectTrigger className="h-9 rounded-md border-gray-200">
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

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label htmlFor="exp-amount" className={EXPENSE_FORM_LABEL_CLASS}>
                Amount <span className="text-red-500">*</span>
              </label>
              <NumberInput
                id="exp-amount"
                min={0}
                step="0.01"
                className={expenseFormInputClass()}
                placeholder="0.00"
                value={formData.amount}
                onChange={(e) => set("amount", e.target.value)}
                onWheel={(e) => e.currentTarget.blur()}
              />
            </div>
            <div>
              <label className={EXPENSE_FORM_LABEL_CLASS}>Currency</label>
              <CurrencySelect
                workspaceId={workspaceId}
                value={formData.currency || workspaceCurrency}
                onChange={(code) => {
                  set("currency", code);
                  setManualOverride(false);
                }}
              />
            </div>
          </div>
          {currencyNotEnabled ? (
            <UnknownWorkspaceCurrencyWarning
              workspaceId={workspaceId}
              currencyCode={formData.currency}
            />
          ) : null}
          <ExpenseExchangeRateFields
            workspaceId={workspaceId}
            currency={formData.currency || workspaceCurrency}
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
        </ExpenseFormSection>
      </ExpenseFormSectionWrapper>

      {invoiceSection ? (
        <ExpenseFormSectionWrapper id={1}>
          <ExpenseFormSection title="Invoices">
            {invoiceSection}
          </ExpenseFormSection>
        </ExpenseFormSectionWrapper>
      ) : null}

      <ExpenseFormSectionWrapper id={2}>
        <ExpenseFormSection title="Classification">
          {/* Category — only when no split items */}
          {formData.items.length === 0 ? (
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className={EXPENSE_FORM_LABEL_CLASS}>
                  Category
                </label>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-xs text-gray-600 hover:bg-gray-100"
                  onClick={() => setCategorySheetOpen(true)}
                >
                  <Plus className="mr-1 h-3 w-3" /> New
                </Button>
              </div>
              <Select
                value={formData.category || "none"}
                onValueChange={(v) => set("category", v === "none" ? "" : v)}
              >
                <SelectTrigger className="h-9 rounded-md border-gray-200">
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
          ) : null}

          {/* Taxes */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <label className={EXPENSE_FORM_LABEL_CLASS}>Taxes</label>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs text-gray-600 hover:bg-gray-100"
                onClick={() =>
                  setFormData((p) => ({
                    ...p,
                    taxes: [...p.taxes, { name: "", rate: "" }],
                  }))
                }
              >
                <Plus className="mr-1 h-3 w-3" /> Add tax
              </Button>
            </div>
            {formData.taxes.map((tax: any, idx: number) => (
              <div key={idx} className="flex items-end gap-3">
                <div className="flex-1">
                  <label className="mb-1 block text-[10px] font-medium uppercase text-gray-500">
                    Tax name
                  </label>
                  <Input
                    className={expenseFormInputClass()}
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
                <div className="w-24">
                  <label className="mb-1 block text-[10px] font-medium uppercase text-gray-500">
                    Rate (%)
                  </label>
                  <NumberInput
                    min={0}
                    step="0.01"
                    className={expenseFormInputClass()}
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
              <div className="rounded-md bg-gray-50 px-3 py-2 text-right text-xs font-medium text-gray-700">
                Tax: {formatMoney(
                  calcTax(parseFloat(formData.amount) || 0, formData.taxes),
                  formData.currency || workspaceCurrency,
                )}
              </div>
            )}
          </div>

          {formData.taxes.length > 0 && (
            <div className="flex items-center justify-between rounded-lg border border-[#e5e7eb] bg-gray-50 px-4 py-3">
              <span className="text-sm text-gray-600">Total (inc. tax)</span>
              <span className="text-lg font-semibold tabular-nums text-gray-900">
                {formatMoney(
                  (parseFloat(formData.amount) || 0) +
                  calcTax(parseFloat(formData.amount) || 0, formData.taxes),
                  formData.currency || workspaceCurrency,
                )}
              </span>
            </div>
          )}

          <div className="space-y-3 border-t border-gray-100 pt-4">
            <div className="flex items-center justify-between">
              <label className={EXPENSE_FORM_LABEL_CLASS}>
              Line items
              </label>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs text-gray-600 hover:bg-gray-100"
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
                <Plus className="mr-1 h-3 w-3" /> Add item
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
                    <div className="space-y-1">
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
                    <button
                      type="button"
                      className="absolute -top-2 -right-2 w-5 h-5 bg-red-100 text-red-600 rounded-full flex items-center justify-center hover:bg-red-200 opacity-0 group-hover:opacity-100 transition-opacity border border-red-200 shadow-sm text-xs font-bold"
                      onClick={() => {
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
        </ExpenseFormSection>
      </ExpenseFormSectionWrapper>

      <ExpenseFormSectionWrapper id={3}>
        <ExpenseFormSection title="Period & notes">
          <div>
            <label htmlFor="expense-period-range" className={EXPENSE_FORM_LABEL_CLASS}>
              Expense period
            </label>
            <DatePickerWithRange
              id="expense-period-range"
              value={expensePeriodRange}
              onChange={handleExpensePeriodChange}
              placeholder="Select date range"
              numberOfMonths={1}
              variant="form"
              popoverModal={false}
            />
          </div>

          <div>
            <label htmlFor="exp-desc" className={EXPENSE_FORM_LABEL_CLASS}>
              Notes
            </label>
            <Textarea
              id="exp-desc"
              className={cn(
                expenseFormInputClass(),
                "min-h-[72px] resize-none py-2",
              )}
              placeholder="Notes"
              value={formData.description}
              onChange={(e) => set("description", e.target.value)}
            />
          </div>
        </ExpenseFormSection>
      </ExpenseFormSectionWrapper>
    </form>
      <ExpenseCategoryForm
        open={categorySheetOpen}
        onOpenChange={setCategorySheetOpen}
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

// ─── Page ────────────────────────────────────────────────────────────────────

export default function NewExpensePage() {
  const router = useRouter();
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = userData?.active_workspace?.id;

  const [invoiceIds, setInvoiceIds] = useState<string[]>([]);
  const [ocrResults, setOcrResults] = useState<any[]>([]);
  const [saving, setSaving] = useState(false);
  const navigationGuardRef = useRef(null);
  const ocrDefaults = mergeOcrResults(ocrResults);
  const backHref = workspacePath(workspaceId, "/expenses");

  const handleInvoiceCreated = (invoiceId: string) => {
    setInvoiceIds((prev) => prev.includes(invoiceId) ? prev : [...prev, invoiceId]);
  };

  const handleOcrComplete = (result: any) => {
    if (!result?.id) return;
    setOcrResults((prev) => {
      const idx = prev.findIndex((r) => r.id === result.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = result;
        return next;
      }
      return [...prev, result];
    });
  };

  const handleRemoveInvoice = (invoiceId?: string) => {
    if (!invoiceId) return;
    setInvoiceIds((prev) => prev.filter((id) => id !== invoiceId));
    setOcrResults((prev) => prev.filter((r) => r.id !== invoiceId));
  };

  const handleSuccess = () => {
    const guard = navigationGuardRef.current;
    if (guard) {
      guard.navigateAfterSave(workspacePath(workspaceId, "/expenses"));
      return;
    }
    router.push(workspacePath(workspaceId, "/expenses"));
  };

  if (!workspaceId) {
    return (
      <div className="flex h-full items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
      </div>
    );
  }

  return (
    <>
    <ExpenseFormShell
      title="New expense"
      backHref={backHref}
      onBack={() => {
        const guard = navigationGuardRef.current;
        if (guard) guard.requestLeave(backHref);
        else router.push(backHref);
      }}
      onCancel={() => {
        const guard = navigationGuardRef.current;
        if (guard) guard.requestLeave(backHref);
        else router.push(backHref);
      }}
      submitLabel="Save expense"
      loading={saving}
      banner={
        Object.keys(ocrDefaults).length > 0 ? (
          <div className="flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 px-3 py-2.5 text-xs text-green-800">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            <span>Fields pre-filled from invoice — review and save.</span>
          </div>
        ) : null
      }
    >
      <NewExpenseForm
        workspaceId={workspaceId}
        defaults={ocrDefaults}
        invoiceIds={invoiceIds}
        onSavingChange={setSaving}
        navigationGuardRef={navigationGuardRef}
        invoiceSection={
          <InvoicePanel
            embedded
            workspaceId={workspaceId}
            onInvoiceCreated={handleInvoiceCreated}
            onOcrComplete={handleOcrComplete}
            onRemove={handleRemoveInvoice}
          />
        }
        onSuccess={handleSuccess}
      />
    </ExpenseFormShell>
    </>
  );
}

NewExpensePage.getLayout = function getLayout(page: ReactNode) {
  return <MainLayout>{page}</MainLayout>;
};
