// @ts-nocheck
"use client";

import { useState, useEffect, useCallback, useRef, useMemo } from "react";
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
import apiClient from "@/lib/apiClient";
import expenseService from "@/lib/expenseService";
import { listEventActivations } from "@/lib/eventActivationsService";
import useSWR from "swr";
import { Loader2, Plus } from "lucide-react";
import ExpenseFormInvoiceField from "@/components/expenses/ExpenseFormInvoiceField";
import { toast } from "react-hot-toast";
import { UnsavedChangesDialog } from "@/components/ui/unsaved-changes-dialog";
import {
  useFormPagePersistence,
  useRegisterFormSaveHandler,
  type FormNavigationGuardApi,
} from "@/hooks/useFormPagePersistence";
import {
  buildFormDraftKey,
  clearFormDraft,
  loadFormDraft,
} from "@/lib/formDraftStorage";
import ExpenseCategoryForm from "@/components/expenses/ExpenseCategoryForm";
import CurrencySelect from "@/components/expenses/CurrencySelect";
import { UnknownWorkspaceCurrencyWarning } from "@/components/expenses/UnknownWorkspaceCurrencyWarning";
import ExpenseExchangeRateFields from "@/components/expenses/ExpenseExchangeRateFields";
import { isWorkspaceCurrencyEnabled } from "@/lib/workspaceCurrencyCodes";

function isExpenseFormDraftMeaningful(data: any): boolean {
  if (!data || typeof data !== "object") return false;
  if (String(data.name || "").trim()) return true;
  if (String(data.description || "").trim()) return true;
  const amount = parseFloat(data.amount);
  if (Number.isFinite(amount) && amount > 0) return true;
  if (data.spent_from || data.spent_to) return true;
  if (Array.isArray(data.items) && data.items.length > 0) return true;
  if (Array.isArray(data.taxes) && data.taxes.length > 0) return true;
  if (data.category) return true;
  if (data.activation) return true;
  return false;
}

function getInitialFormData(
  editingExpense: any,
  defaultEventId: string,
  ocrDefaults?: Record<string, any>,
  defaultExpenseCurrency?: string,
) {
  const items = (editingExpense?.items ?? []).map((item: any) => ({
    id: item.id,
    name: item.name || "",
    category: item.category || "",
    amount: String(item.amount || ""),
    description: item.description || "",
    taxes: item.taxes || [],
  }));

  if (!editingExpense) {
    // Normalise OCR items so taxes are always an array with string rate fields
    const ocrItems = (ocrDefaults?.items ?? []).map((it: any) => ({
      ...it,
      taxes: (it.taxes || []).map((t: any) => ({
        name: String(t.name ?? ""),
        rate: String(t.rate ?? ""),
        amount: t.amount,
      })),
    }));

    return {
      name: ocrDefaults?.name ?? "",
      description: ocrDefaults?.description ?? "",
      event: defaultEventId || "none",
      activation: "",
      category: "",
      amount: ocrDefaults?.amount ?? "",
      currency: ocrDefaults?.currency ?? defaultExpenseCurrency ?? "USD",
      spent_from: ocrDefaults?.spent_from ?? "",
      spent_to: ocrDefaults?.spent_to ?? "",
      items: ocrItems,
      // Top-level taxes: from OCR summary (US receipts, utility bills)
      taxes: (ocrDefaults?.taxes ?? []).map((t: any) => ({
        name: String(t.name ?? ""),
        rate: String(t.rate ?? ""),
      })),
    };
  }
  return {
    name: editingExpense.name ?? "",
    description: editingExpense.description ?? "",
    event: editingExpense.event || defaultEventId || "none",
    activation: editingExpense.activation ?? "",
    category: editingExpense.category ?? "",
    amount: String(editingExpense.amount ?? ""),
    currency: editingExpense.currency ?? "USD",
    spent_from: editingExpense.spent_from ?? "",
    spent_to: editingExpense.spent_to ?? "",
    items,
    taxes: editingExpense.taxes ?? [],
  };
}

interface ExpenseFormProps {
  workspaceId: string;
  defaultEventId?: string;
  defaultCategoryId?: string;
  editingExpense?: any;
  /** Pre-filled values extracted from an uploaded invoice via OCR. */
  ocrDefaults?: Record<string, any>;
  /** Event default expense currency (falls back to workspace base). */
  defaultExpenseCurrency?: string;
  onSuccess?: (expense: any) => void;
  onCancel?: () => void;
  submitLabel?: string;
  onNavigationGuard?: (api: FormNavigationGuardApi) => void;
  /** When true, the event field is shown but cannot be changed. */
  lockEvent?: boolean;
}

export default function ExpenseForm({
  workspaceId,
  defaultEventId = "",
  defaultCategoryId = "",
  editingExpense,
  ocrDefaults,
  defaultExpenseCurrency,
  onSuccess,
  onCancel,
  submitLabel,
  onNavigationGuard,
  lockEvent = false,
}: ExpenseFormProps) {
  const [saving, setSaving] = useState(false);
  const [categorySheetOpen, setCategorySheetOpen] = useState(false);
  const [invoiceIds, setInvoiceIds] = useState<string[]>(() =>
    (editingExpense?.invoices ?? [])
      .map((invoice: any) => invoice?.id)
      .filter(Boolean)
      .map(String),
  );
  const handleInvoiceIdsChange = useCallback((ids: string[]) => {
    setInvoiceIds(ids);
  }, []);
  const applyOcrPrefill = useCallback((defaults: Record<string, string>) => {
    setFormData((prev) => ({
      ...prev,
      name: prev.name?.trim() ? prev.name : defaults.name || prev.name,
      description: prev.description?.trim()
        ? prev.description
        : defaults.description || prev.description,
      amount: defaults.amount || prev.amount,
      currency: defaults.currency || prev.currency,
      spent_from: defaults.spent_from || prev.spent_from,
      spent_to: defaults.spent_to || prev.spent_to,
    }));
  }, []);
  const [formData, setFormData] = useState(() =>
    getInitialFormData(
      editingExpense,
      defaultEventId,
      ocrDefaults,
      defaultExpenseCurrency || "USD",
    ),
  );
  const [exchangeRate, setExchangeRate] = useState<number | null>(
    editingExpense?.exchange_rate != null
      ? parseFloat(String(editingExpense.exchange_rate))
      : null,
  );
  const [manualOverride, setManualOverride] = useState(
    Boolean(editingExpense?.manual_exchange_rate),
  );
  const [rateSource, setRateSource] = useState<string | null>(
    editingExpense?.manual_exchange_rate ? "manual" : null,
  );
  const [manualRequired, setManualRequired] = useState(false);
  const [baseline, setBaseline] = useState(null);
  const draftRestoreRef = useRef(false);
  const entityId = editingExpense?.id
    ? String(editingExpense.id)
    : defaultEventId
      ? `new:${defaultEventId}`
      : "new";

  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceCurrency = userData?.active_workspace?.currency || "USD";
  const resolvedDefaultCurrency =
    defaultExpenseCurrency || workspaceCurrency;
  const { data: currenciesData } = useSWR(
    workspaceId ? `workspace-currencies-${workspaceId}` : null,
    () => apiClient.getWorkspaceCurrencies(workspaceId),
  );
  const currencyNotEnabled = !isWorkspaceCurrencyEnabled(
    currenciesData,
    formData.currency,
  );

  useEffect(() => {
    if (editingExpense) {
      setFormData(getInitialFormData(editingExpense, defaultEventId));
      setExchangeRate(
        editingExpense.exchange_rate != null
          ? parseFloat(String(editingExpense.exchange_rate))
          : null,
      );
      setManualOverride(Boolean(editingExpense.manual_exchange_rate));
      setRateSource(editingExpense.manual_exchange_rate ? "manual" : null);
    } else if (ocrDefaults) {
      setFormData(
        getInitialFormData(null, defaultEventId, ocrDefaults, resolvedDefaultCurrency),
      );
    }
  }, [editingExpense, ocrDefaults, defaultEventId, resolvedDefaultCurrency]);

  useEffect(() => {
    if (editingExpense || ocrDefaults?.currency) return;
    setFormData((p) => {
      const event = defaultEventId || p.event;
      const category = defaultCategoryId || p.category;
      const currency = p.currency || resolvedDefaultCurrency;
      if (
        p.event === event &&
        p.category === category &&
        p.currency === currency
      ) {
        return p;
      }
      return { ...p, event, category, currency };
    });
  }, [
    defaultEventId,
    defaultCategoryId,
    resolvedDefaultCurrency,
    editingExpense,
    ocrDefaults?.currency,
  ]);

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
      ? ["expense-form-activations", workspaceId, selectedEventId]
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
    if (!workspaceId || draftRestoreRef.current) return;
    draftRestoreRef.current = true;

    const key = buildFormDraftKey(workspaceId, "expense", entityId);
    if (!editingExpense) {
      const staleSharedKey = buildFormDraftKey(workspaceId, "expense", "new");
      if (staleSharedKey !== key) {
        const sharedDraft = loadFormDraft(staleSharedKey);
        if (
          sharedDraft?.data &&
          !isExpenseFormDraftMeaningful(sharedDraft.data)
        ) {
          clearFormDraft(staleSharedKey);
        }
      }
      const draft = loadFormDraft(key);
      if (draft?.data && isExpenseFormDraftMeaningful(draft.data)) {
        setFormData(draft.data);
        setBaseline(JSON.parse(JSON.stringify(draft.data)));
        toast.success("Restored unsaved draft", {
          id: "expense-draft-restored",
        });
        return;
      }
      if (draft?.data) {
        clearFormDraft(key);
      }
    }

    const timer = window.setTimeout(() => {
      setFormData((current) => {
        setBaseline(JSON.parse(JSON.stringify(current)));
        return current;
      });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [workspaceId, entityId, editingExpense?.id]);

  const persistence = useFormPagePersistence({
    workspaceId,
    formType: "expense",
    entityId,
    formData,
    baseline,
    ready: baseline !== null,
    enableDraft: isExpenseFormDraftMeaningful(formData),
    onRestore: editingExpense ? (data) => setFormData(data) : undefined,
  });

  useEffect(() => {
    onNavigationGuard?.({
      isDirty: persistence.isDirty,
      clearDraft: persistence.clearDraft,
      requestLeave: persistence.requestLeave,
      navigateAfterSave: persistence.navigateAfterSave,
      guard: persistence.guard,
    });
  }, [
    onNavigationGuard,
    persistence.isDirty,
    persistence.clearDraft,
    persistence.requestLeave,
    persistence.navigateAfterSave,
    // Intentionally omit persistence.guard — new object every render.
  ]);

  const handleChange = (field: string, value: string | number) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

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

  const calculateTaxAmount = (baseAmount: number, taxes: any[]) => {
    return taxes.reduce(
      (acc, tax) => acc + (baseAmount * (parseFloat(tax.rate) || 0)) / 100,
      0,
    );
  };

  const handleAddTax = () => {
    setFormData((prev) => ({
      ...prev,
      taxes: [...prev.taxes, { name: "", rate: "" }],
    }));
  };

  const handleRemoveTax = (idx: number) => {
    setFormData((prev) => ({
      ...prev,
      taxes: prev.taxes.filter((_, i) => i !== idx),
    }));
  };

  const handleTaxChange = (idx: number, field: string, value: string) => {
    const newTaxes = [...formData.taxes];
    newTaxes[idx][field] = value;
    setFormData((prev) => ({ ...prev, taxes: newTaxes }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name?.trim()) {
      toast.error("Enter a name for this expense");
      return;
    }
    const amount = parseFloat(formData.amount);
    if (isNaN(amount) || amount < 0) {
      toast.error("Enter a valid amount");
      return;
    }
    if (
      formData.spent_from &&
      formData.spent_to &&
      formData.spent_from > formData.spent_to
    ) {
      toast.error("'From' date must be before 'To' date");
      return;
    }
    if (currencyNotEnabled) {
      const code = (formData.currency || "").toUpperCase();
      toast.error(
        `${code} is not enabled in this workspace. Add it under Settings → Currencies first.`,
      );
      return;
    }

    const baseAmount = parseFloat(formData.amount) || 0;
    const taxes = formData.taxes.map((t: any) => {
      const rate = parseFloat(t.rate) || 0;
      return {
        name: t.name.trim(),
        rate,
        amount: (baseAmount * rate) / 100,
      };
    });
    const tax_amount = taxes.reduce((acc, t) => acc + t.amount, 0);

    setSaving(true);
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
        amount: baseAmount,
        currency: formData.currency,
        spent_from: formData.spent_from || null,
        spent_to: formData.spent_to || null,
        taxes,
        tax_amount,
        ...(invoiceIds.length || editingExpense
          ? { invoice_ids: invoiceIds }
          : {}),
        ...(formData.currency?.toUpperCase() !== workspaceCurrency.toUpperCase()
          ? {
              exchange_rate: exchangeRate,
              manual_exchange_rate: manualOverride,
            }
          : {}),
        items: formData.items.map((it: any) => {
          const itBase = parseFloat(it.amount) || 0;
          const itTaxes = (it.taxes || []).map((t: any) => {
            const r = parseFloat(t.rate) || 0;
            return { name: t.name.trim(), rate: r, amount: (itBase * r) / 100 };
          });
          const itTaxAmt = itTaxes.reduce((acc, t) => acc + t.amount, 0);
          return {
            name: it.name.trim(),
            category: it.category || null,
            amount: itBase,
            description: it.description?.trim() || "",
            taxes: itTaxes,
            tax_amount: itTaxAmt,
          };
        }),
      };
      const expense = editingExpense
        ? await expenseService.updateExpense(
            workspaceId,
            editingExpense.id,
            payload,
          )
        : await expenseService.createExpense(workspaceId, payload);
      persistence.clearDraft();
      if (
        editingExpense?.status === "approved" &&
        expense?.status === "draft"
      ) {
        toast.success("Expense updated — set to draft; approve again when ready");
      } else {
        toast.success(editingExpense ? "Expense updated" : "Expense saved");
      }
      onSuccess?.(expense);
    } catch (err: any) {
      const data = err?.response?.data || err?.data;
      if (data && typeof data === "object" && !Array.isArray(data)) {
        const messages: string[] = [];
        for (const [field, list] of Object.entries(data)) {
          const msg = Array.isArray(list) ? list.join(" ") : String(list);
          if (msg) messages.push(`${field}: ${msg}`);
        }
        if (messages.length) {
          toast.error(messages.join(" "));
          return;
        }
      }
      toast.error(err?.message || "Failed to save expense");
    } finally {
      setSaving(false);
    }
  };

  useRegisterFormSaveHandler(persistence.guard.registerSaveHandler, async () => {
    await handleSubmit({ preventDefault: () => {} } as React.FormEvent);
  });

  const handleCancel = () => {
    if (!onCancel) return;
    persistence.requestLeave(onCancel);
  };

  return (
    <>
    <form onSubmit={handleSubmit} className="space-y-5">
      {/* Name */}
      <div className="space-y-2">
        <Label htmlFor="expense-name">
          Name <span className="text-red-500">*</span>
        </Label>
        <Input
          id="expense-name"
          placeholder="e.g. Catering, Venue rental"
          value={formData.name}
          onChange={(e) => handleChange("name", e.target.value)}
        />
      </div>

      <ExpenseFormInvoiceField
        workspaceId={workspaceId}
        existingInvoices={editingExpense?.invoices}
        onInvoiceIdsChange={handleInvoiceIdsChange}
        onOcrPrefill={applyOcrPrefill}
      />

      {/* Event */}
      <div className="space-y-2">
        <Label>Event</Label>
        <Select
          value={formData.event || ""}
          onValueChange={(v) => {
            handleChange("event", v);
            handleChange("activation", "");
          }}
          disabled={lockEvent}
        >
          <SelectTrigger disabled={lockEvent}>
            <SelectValue placeholder="Select event" />
          </SelectTrigger>
          <SelectContent>
            {lockEvent ? null : (
              <SelectItem value="none">No event (General expense)</SelectItem>
            )}
            {events.length > 0 &&
              events.map((ev: any) => (
                <SelectItem key={ev.id} value={ev.id}>
                  {ev.name}
                </SelectItem>
              ))}
          </SelectContent>
        </Select>
      </div>

      {selectedEventId ? (
        <div className="space-y-2">
          <Label>Activity</Label>
          <Select
            value={formData.activation || "none"}
            onValueChange={(v) =>
              handleChange("activation", v === "none" ? "" : v)
            }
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

      {/* Amount & Currency */}
      <div className="grid grid-cols-3 gap-3">
        <div className="col-span-2 space-y-2">
          <Label htmlFor="expense-amount">
            Amount <span className="text-red-500">*</span>
          </Label>
          <NumberInput
            id="expense-amount"
            min={0}
            step="0.01"
            placeholder="0.00"
            value={formData.amount}
            onChange={(e) => handleChange("amount", e.target.value)}
            onWheel={(e) => e.currentTarget.blur()}
          />
        </div>
        <div className="space-y-2">
          <Label>Currency</Label>
          <CurrencySelect
            workspaceId={workspaceId}
            value={formData.currency || workspaceCurrency}
            onChange={(code) => {
              handleChange("currency", code);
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

      {/* Taxes section */}
      <div className="space-y-4 pt-2 border-t border-gray-100">
        <div className="flex items-center justify-between">
          <Label className="text-sm font-semibold">Taxes</Label>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs text-primary hover:bg-primary/10 gap-1"
            onClick={handleAddTax}
          >
            <Plus className="h-3 w-3" /> Add Tax
          </Button>
        </div>
        {formData.taxes.length > 0 && (
          <div className="space-y-3">
            {formData.taxes.map((tax, idx) => (
              <div key={idx} className="flex gap-3 items-end">
                <div className="flex-1 space-y-1">
                  <Label className="text-[10px] uppercase text-muted-foreground">
                    Tax Name
                  </Label>
                  <Input
                    className="h-8 text-sm"
                    placeholder="e.g. GST, TDS"
                    value={tax.name}
                    onChange={(e) =>
                      handleTaxChange(idx, "name", e.target.value)
                    }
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
                    onChange={(e) =>
                      handleTaxChange(idx, "rate", e.target.value)
                    }
                    onWheel={(e) => e.currentTarget.blur()}
                  />
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 text-red-500 hover:text-red-600 hover:bg-red-50"
                  onClick={() => handleRemoveTax(idx)}
                >
                  <span className="text-lg">×</span>
                </Button>
              </div>
            ))}
            <div className="p-2 bg-orange-50 rounded text-right text-xs font-medium text-orange-800">
              Tax Amount: {workspaceCurrency}{" "}
              {calculateTaxAmount(
                parseFloat(formData.amount) || 0,
                formData.taxes,
              ).toFixed(2)}
            </div>
          </div>
        )}
      </div>
      {formData.taxes.length > 0 && (
        <div className="p-4 bg-gray-300 rounded-lg  shadow-lg">
          <div className="flex justify-between items-center">
            <span className="text-sm opacity-80">Total Amount (Inc. Tax)</span>
            <span className="text-xl font-bold">
              {workspaceCurrency}{" "}
              {(
                (parseFloat(formData.amount) || 0) +
                calculateTaxAmount(
                  parseFloat(formData.amount) || 0,
                  formData.taxes,
                )
              ).toLocaleString(undefined, { minimumFractionDigits: 2 })}
            </span>
          </div>
        </div>
      )}
      {/* Category - only when not splitting */}
      {formData.items.length === 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <Label>Category</Label>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="shrink-0 h-7 px-2 text-xs text-primary hover:text-primary/80 hover:bg-primary/10"
              onClick={() => setCategorySheetOpen(true)}
            >
              <Plus className="h-3 w-3 mr-1" /> New
            </Button>
          </div>
          <Select
            value={formData.category || "none"}
            onValueChange={(v) =>
              handleChange("category", v === "none" ? "" : v)
            }
          >
            <SelectTrigger className="justify-start gap-2 [&>svg]:ml-auto">
              {formData.category
                ? (() => {
                    const selected = categories.find(
                      (c: any) => String(c.id) === String(formData.category),
                    );
                    return selected ? (
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{
                          backgroundColor: selected.color || "#6B7280",
                        }}
                        aria-hidden
                      />
                    ) : null;
                  })()
                : null}
              <span
                className={
                  formData.category
                    ? "min-w-0 flex-1 truncate text-left"
                    : "min-w-0 flex-1 truncate text-left text-muted-foreground"
                }
              >
                {formData.category
                  ? categories.find(
                      (c: any) => String(c.id) === String(formData.category),
                    )?.name || "Select category"
                  : "Select category"}
              </span>
              <SelectValue className="sr-only" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">No category</SelectItem>
              {categories.map((cat: any) => (
                <SelectItem key={cat.id} value={cat.id}>
                  {cat.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {/* Split Items Section */}
      <div className="space-y-4 pt-2 border-t border-gray-100">
        <div className="flex items-center justify-between">
          <Label className="text-sm font-semibold">Line items</Label>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs text-primary hover:bg-primary/10 gap-1"
            onClick={() => {
              const newItems = [
                ...formData.items,
                { name: "", category: "", amount: "", description: "" },
              ];
              setFormData((p) => ({ ...p, items: newItems }));
            }}
          >
            <Plus className="h-3 w-3" /> Add Item
          </Button>
        </div>

        {formData.items.length > 0 ? (
          <div className="space-y-4">
            {formData.items.map((item, idx) => (
              <div
                key={idx}
                className="p-3 bg-gray-50 rounded-lg border border-gray-200 relative group"
              >
                <div className="grid grid-cols-2 gap-3 mb-3">
                  <div className="space-y-1.5">
                    <Label className="text-[10px] uppercase text-muted-foreground">
                      Item Name
                    </Label>
                    <Input
                      className="h-8 text-sm"
                      placeholder="Line item name"
                      value={item.name}
                      onChange={(e) => {
                        const newItems = [...formData.items];
                        newItems[idx].name = e.target.value;
                        setFormData((p) => ({ ...p, items: newItems }));
                      }}
                    />
                  </div>
                  <div className="space-y-1.5">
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
                        const newItems = [...formData.items];
                        newItems[idx].amount = e.target.value;
                        const total = newItems.reduce(
                          (acc, it) => acc + (parseFloat(it.amount) || 0),
                          0,
                        );
                        setFormData((p) => ({
                          ...p,
                          items: newItems,
                          amount: String(total),
                        }));
                      }}
                      onWheel={(e) => e.currentTarget.blur()}
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <Label className="text-[10px] uppercase text-muted-foreground">
                      Category
                    </Label>
                    <button
                      type="button"
                      className="text-[10px] text-primary hover:underline"
                      onClick={() => setCategorySheetOpen(true)}
                    >
                      + New
                    </button>
                  </div>
                  <Select
                    value={item.category || "none"}
                    onValueChange={(v) => {
                      const newItems = [...formData.items];
                      newItems[idx].category = v === "none" ? "" : v;
                      setFormData((p) => ({ ...p, items: newItems }));
                    }}
                  >
                    <SelectTrigger className="h-8 justify-start gap-2 bg-white text-sm [&>svg]:ml-auto">
                      {item.category
                        ? (() => {
                            const selected = categories.find(
                              (c: any) =>
                                String(c.id) === String(item.category),
                            );
                            return selected ? (
                              <span
                                className="h-2 w-2 shrink-0 rounded-full"
                                style={{
                                  backgroundColor:
                                    selected.color || "#6B7280",
                                }}
                                aria-hidden
                              />
                            ) : null;
                          })()
                        : null}
                      <span
                        className={
                          item.category
                            ? "min-w-0 flex-1 truncate text-left"
                            : "min-w-0 flex-1 truncate text-left text-muted-foreground"
                        }
                      >
                        {item.category
                          ? categories.find(
                              (c: any) =>
                                String(c.id) === String(item.category),
                            )?.name || "Select category"
                          : "Select category"}
                      </span>
                      <SelectValue className="sr-only" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">No category</SelectItem>
                      {categories.map((cat: any) => (
                        <SelectItem key={cat.id} value={cat.id}>
                          {cat.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Item-level Taxes */}
                <div className="mt-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] uppercase text-muted-foreground font-semibold">
                      Item Taxes
                    </span>
                    <button
                      type="button"
                      className="text-[10px] text-primary hover:underline"
                      onClick={() => {
                        const newItems = [...formData.items];
                        newItems[idx].taxes = [
                          ...(newItems[idx].taxes || []),
                          { name: "", rate: "" },
                        ];
                        setFormData((p) => ({ ...p, items: newItems }));
                      }}
                    >
                      + Add Tax
                    </button>
                  </div>
                  {(item.taxes || []).map((t, tIdx) => {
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
                            const newItems = [...formData.items];
                            newItems[idx].taxes[tIdx].name = e.target.value;
                            setFormData((p) => ({ ...p, items: newItems }));
                          }}
                        />
                        <NumberInput
                          min={0}
                          step="0.01"
                          className="h-7 w-16 text-[10px]"
                          placeholder="%"
                          value={t.rate}
                          onChange={(e) => {
                            const newItems = [...formData.items];
                            newItems[idx].taxes[tIdx].rate = e.target.value;
                            setFormData((p) => ({ ...p, items: newItems }));
                          }}
                          onWheel={(e) => e.currentTarget.blur()}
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
                            const newItems = [...formData.items];
                            newItems[idx].taxes = newItems[idx].taxes.filter(
                              (_, i) => i !== tIdx,
                            );
                            setFormData((p) => ({ ...p, items: newItems }));
                          }}
                        >
                          ×
                        </button>
                      </div>
                    );
                  })}
                  {/* Per-item total inc. tax */}
                  {(item.taxes || []).length > 0 &&
                    (parseFloat(item.amount) || 0) > 0 && (
                      <div className="text-right text-[10px] font-semibold text-orange-800 bg-orange-50 rounded px-2 py-1">
                        Item total:{" "}
                        {(
                          (parseFloat(item.amount) || 0) +
                          calculateTaxAmount(
                            parseFloat(item.amount) || 0,
                            item.taxes || [],
                          )
                        ).toFixed(2)}
                      </div>
                    )}
                </div>
                <button
                  type="button"
                  className="absolute -top-2 -right-2 w-5 h-5 bg-red-100 text-red-600 rounded-full flex items-center justify-center hover:bg-red-200 opacity-0 group-hover:opacity-100 transition-opacity border border-red-200 shadow-sm"
                  onClick={() => {
                    const newItems = formData.items.filter((_, i) => i !== idx);
                    const total = newItems.reduce(
                      (acc, it) => acc + (parseFloat(it.amount) || 0),
                      0,
                    );
                    setFormData((p) => ({
                      ...p,
                      items: newItems,
                      amount: String(total || p.amount),
                    }));
                  }}
                >
                  <span className="text-xs font-bold">×</span>
                </button>
              </div>
            ))}
          </div>
        ) : null}
      </div>

      {/* Date range */}
      <div className="space-y-2">
        <Label htmlFor="expense-period-range">Expense period</Label>
        <DatePickerWithRange
          id="expense-period-range"
          value={expensePeriodRange}
          onChange={handleExpensePeriodChange}
          placeholder="Select dates"
          numberOfMonths={1}
          variant="form"
          popoverModal={false}
        />
      </div>

      {/* Notes */}
      <div className="space-y-2">
        <Label htmlFor="expense-description">Notes</Label>
        <Textarea
          id="expense-description"
          className="min-h-[72px] resize-none"
          placeholder="Notes"
          value={formData.description}
          onChange={(e) => handleChange("description", e.target.value)}
        />
      </div>

      <div className="flex gap-2 justify-end pt-2">
        {onCancel && (
          <Button type="button" variant="outline" onClick={handleCancel}>
            Cancel
          </Button>
        )}
        <Button
          type="submit"
          disabled={saving}
          className="bg-primary hover:bg-primary/90"
        >
          {saving ? (
            <>
              <Loader2 className="w-4 h-4 mr-2 animate-spin" /> Saving...
            </>
          ) : (
            (submitLabel ??
            (editingExpense ? "Update Expense" : "Save Expense"))
          )}
        </Button>
      </div>
    </form>
      <ExpenseCategoryForm
        open={categorySheetOpen}
        onOpenChange={setCategorySheetOpen}
        workspaceId={workspaceId}
        onSuccess={(created) => {
          mutateCategories?.();
          if (created?.id) handleChange("category", created.id);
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
