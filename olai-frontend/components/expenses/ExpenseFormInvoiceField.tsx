import { useEffect, useId, useRef, useState } from "react";
import {
  FileText,
  Loader2,
  Plus,
  UploadCloud,
  X,
} from "lucide-react";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { toast } from "react-hot-toast";
import expenseService from "@/lib/expenseService";

type Phase = "uploading" | "scanning" | "done" | "error";

type InvoiceRow = {
  key: string;
  id?: string;
  name: string;
  phase: Phase;
};

function parseOcrAmount(raw: unknown): string {
  const n = parseFloat(String(raw ?? "").replace(/[^\d.]/g, ""));
  return Number.isFinite(n) && n > 0 ? n.toFixed(2) : "";
}

export function ocrToExpensePrefill(ocr: any): Record<string, string> {
  if (!ocr) return {};
  const d: Record<string, string> = {};
  if (ocr.vendor_name) d.name = String(ocr.vendor_name);
  if (ocr.invoice_date) {
    const date = String(ocr.invoice_date).slice(0, 10);
    d.spent_from = date;
    d.spent_to = date;
  }
  if (ocr.invoice_number) d.description = `Invoice #${ocr.invoice_number}`;
  if (ocr.currency) d.currency = String(ocr.currency).toUpperCase();
  const amount = parseOcrAmount(ocr.total_amount);
  if (amount) d.amount = amount;
  return d;
}

function existingInvoiceName(invoice: any): string {
  return (
    invoice?.vendor_name ||
    invoice?.invoice_number ||
    (invoice?.file_url ? String(invoice.file_url).split("/").pop() : "") ||
    "Invoice"
  );
}

interface ExpenseFormInvoiceFieldProps {
  workspaceId: string;
  existingInvoices?: any[];
  onInvoiceIdsChange: (ids: string[]) => void;
  onOcrPrefill?: (defaults: Record<string, string>) => void;
}

export default function ExpenseFormInvoiceField({
  workspaceId,
  existingInvoices = [],
  onInvoiceIdsChange,
  onOcrPrefill,
}: ExpenseFormInvoiceFieldProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragActive, setDragActive] = useState(false);
  const [rows, setRows] = useState<InvoiceRow[]>(() =>
    existingInvoices.map((invoice: any) => ({
      key: String(invoice.id),
      id: String(invoice.id),
      name: existingInvoiceName(invoice),
      phase: "done" as Phase,
    })),
  );

  useEffect(() => {
    onInvoiceIdsChange(rows.map((row) => row.id).filter(Boolean) as string[]);
  }, [rows, onInvoiceIdsChange]);

  const updateRow = (key: string, patch: Partial<InvoiceRow>) => {
    setRows((prev) =>
      prev.map((row) => (row.key === key ? { ...row, ...patch } : row)),
    );
  };

  const addFiles = (files: File[]) => {
    const valid = files.filter((file) => {
      if (!file.type.startsWith("image/") && file.type !== "application/pdf") {
        toast.error(`${file.name}: use a PDF or image`);
        return false;
      }
      if (file.size > 10 * 1024 * 1024) {
        toast.error(`${file.name}: exceeds 10 MB`);
        return false;
      }
      return true;
    });
    if (!valid.length) return;

    const nextRows: InvoiceRow[] = valid.map((file) => ({
      key: `${Date.now()}-${file.name}-${Math.random()}`,
      name: file.name,
      phase: "uploading" as Phase,
    }));
    setRows((prev) => [...prev, ...nextRows]);

    nextRows.forEach((row, index) => {
      const file = valid[index];
      void (async () => {
        try {
          const invoice = await expenseService.uploadInvoice(workspaceId, file);
          updateRow(row.key, { phase: "scanning", id: invoice.id });
          const result = await expenseService.pollInvoiceOcr(
            workspaceId,
            invoice.id,
            { intervalMs: 3000, maxAttempts: 20 },
          );
          updateRow(row.key, { phase: "done", id: invoice.id });
          if (result.ocr_status === "failed") {
            toast.error(`Could not scan ${file.name}`);
            return;
          }
          onOcrPrefill?.(ocrToExpensePrefill({ ...invoice, ...result }));
        } catch (err: any) {
          updateRow(row.key, { phase: "error" });
          toast.error(err?.message || `Failed to upload ${file.name}`);
        }
      })();
    });
  };

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(e.type === "dragenter" || e.type === "dragover");
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files?.length) {
      addFiles(Array.from(e.dataTransfer.files));
    }
  };

  const busy = rows.some(
    (row) => row.phase === "uploading" || row.phase === "scanning",
  );

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <Label>Invoice</Label>
        {rows.length > 0 ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs text-gray-600 hover:bg-gray-100"
            onClick={() => inputRef.current?.click()}
            disabled={busy}
          >
            <Plus className="mr-1 h-3 w-3" /> Add
          </Button>
        ) : null}
      </div>

      <input
        id={inputId}
        ref={inputRef}
        type="file"
        accept=".pdf,image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) addFiles(Array.from(e.target.files));
          e.target.value = "";
        }}
      />

      {rows.length === 0 ? (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          onDragEnter={handleDrag}
          onDragLeave={handleDrag}
          onDragOver={handleDrag}
          onDrop={handleDrop}
          className={cn(
            "flex w-full flex-col items-center justify-center rounded-lg border border-dashed px-3 py-5 text-center transition-colors",
            dragActive
              ? "border-primary bg-primary/5"
              : "border-gray-200 bg-gray-50/60 hover:border-gray-300 hover:bg-gray-50",
          )}
        >
          <UploadCloud className="mb-2 h-5 w-5 text-gray-400" />
          <span className="text-sm font-medium text-gray-700">
            Drop PDF or image
          </span>
          <span className="mt-0.5 text-xs text-gray-400">PDF, PNG, JPG · 10 MB</span>
        </button>
      ) : (
        <div className="space-y-2">
          {rows.map((row) => (
            <div
              key={row.key}
              className="flex items-center gap-2 rounded-md border border-gray-200 bg-white px-2.5 py-2"
            >
              <FileText className="h-4 w-4 shrink-0 text-gray-400" />
              <span className="min-w-0 flex-1 truncate text-sm text-gray-800">
                {row.name}
              </span>
              {row.phase === "uploading" || row.phase === "scanning" ? (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-primary" />
              ) : null}
              {row.phase === "error" ? (
                <span className="text-[11px] font-medium text-red-500">
                  Failed
                </span>
              ) : null}
              <button
                type="button"
                className="rounded p-0.5 text-gray-400 hover:bg-red-50 hover:text-red-500"
                onClick={() =>
                  setRows((prev) => prev.filter((item) => item.key !== row.key))
                }
                aria-label={`Remove ${row.name}`}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
