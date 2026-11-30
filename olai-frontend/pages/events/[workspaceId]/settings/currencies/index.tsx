// @ts-nocheck
import { useMemo, useState, useCallback, useEffect, useRef } from "react";
import { useRouter } from "next/router";
import useSWR, { mutate as globalMutate } from "swr";
import Link from "next/link";
import { Loader2, Plus, Trash2, Search, ChevronDown, Pencil, Info } from "lucide-react";
import SettingsLayout from "@/components/settings/settings-layout";
import { cn } from "@/lib/utils";
import { SectionLoader } from "@/components/ui/loader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { DeleteDialog } from "@/components/ui/delete-dialog";
import apiClient from "@/lib/apiClient";
import toast from "react-hot-toast";
import { workspacePath } from "@/lib/workspacePath";
import {
  buildCurrencyCodeOptions,
  formatCurrencyCodeLabel,
  getCurrencyEnglishName,
  getCurrencySymbol,
} from "@/lib/currencyDisplay";
import {
  CURRENCY_NAME_MAX_LENGTH,
  CURRENCY_SYMBOL_MAX_LENGTH,
  validateCurrencyName,
  validateCurrencySymbol,
} from "@/lib/currencyValidation";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

const FORMAT_OPTIONS = [
  { value: "auto", label: "Default (Intl)" },
  { value: "symbol_before", label: "Symbol before amount" },
  { value: "symbol_after", label: "Symbol after amount" },
  { value: "code_prefix", label: "Code before amount" },
];

const DECIMAL_OPTIONS = [
  { value: "__auto__", label: "Auto" },
  ...[0, 1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({
    value: String(n),
    label: String(n),
  })),
];

function getIsoCurrencyCodes() {
  try {
    if (typeof Intl !== "undefined" && "supportedValuesOf" in Intl) {
      return [...Intl.supportedValuesOf("currency")].sort();
    }
  } catch {
    /* ignore */
  }
  return [
    "AED",
    "AUD",
    "BND",
    "CAD",
    "CNY",
    "EUR",
    "GBP",
    "INR",
    "JPY",
    "SAR",
    "USD",
    "ZAR",
  ];
}

function FieldLabel({ htmlFor, children, required = false }) {
  return (
    <Label
      htmlFor={htmlFor}
      className="mb-1.5 block text-sm font-medium text-gray-900"
    >
      {children}
      {required ? (
        <span className="ml-0.5 text-red-500" aria-hidden>
          *
        </span>
      ) : null}
    </Label>
  );
}

function SearchableSelect({
  value,
  onValueChange,
  options,
  placeholder = "Select",
  searchPlaceholder = "Search",
  disabled,
  id,
  "aria-invalid": ariaInvalid,
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return options;
    return options.filter(
      (o) =>
        String(o.value).toLowerCase().includes(s) ||
        o.label.toLowerCase().includes(s),
    );
  }, [options, q]);

  const selected = options.find((o) => o.value === value);
  const display = selected?.label ?? "";

  return (
    <Popover
      modal={false}
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) setQ("");
      }}
    >
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          disabled={disabled}
          aria-invalid={ariaInvalid}
          className="h-10 w-full justify-between rounded-lg border-gray-200 font-normal"
        >
          <span className="truncate text-left">
            {value ? display : placeholder}
          </span>
          <ChevronDown className="h-4 w-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="w-[min(420px,calc(100vw-2rem))] overflow-hidden p-0"
        align="start"
        sideOffset={4}
      >
        <div className="flex items-center gap-2 border-b px-3 py-2">
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={searchPlaceholder}
            className="h-9 border-0 bg-transparent p-0 shadow-none focus-visible:ring-0"
          />
        </div>
        <div
          className="max-h-[min(280px,50vh)] touch-pan-y overflow-y-auto overscroll-y-contain p-1"
          style={{ WebkitOverflowScrolling: "touch" }}
          onWheel={(e) => {
            e.stopPropagation();
          }}
        >
          {filtered.length === 0 ? (
            <p className="px-2 py-4 text-center text-sm text-muted-foreground">
              No matches
            </p>
          ) : (
            filtered.map((o) => (
              <button
                key={String(o.value)}
                type="button"
                className={cn(
                  "w-full rounded-md px-2 py-2 text-left text-sm outline-none hover:bg-accent focus:bg-accent",
                  value === o.value && "bg-accent",
                )}
                onClick={() => {
                  onValueChange(o.value);
                  setOpen(false);
                  setQ("");
                }}
              >
                {o.label}
              </button>
            ))
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export default function CurrenciesSettingsPage() {
  const router = useRouter();
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = userData?.active_workspace?.id;
  const isAdmin = userData?.permissions?.is_workspace_admin;

  const swrKey = workspaceId
    ? `/v1/workspaces/${workspaceId}/currencies/`
    : null;
  const {
    data: currencies,
    error,
    isLoading,
    mutate,
  } = useSWR(swrKey, () => apiClient.getWorkspaceCurrencies(workspaceId));

  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingRow, setEditingRow] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [deleteId, setDeleteId] = useState(null);
  const [settingBaseId, setSettingBaseId] = useState(null);
  const prefillHandledRef = useRef("");

  const [form, setForm] = useState({
    code: "",
    symbol: "",
    name: "",
    decimal_places: "__auto__",
    format: "auto",
  });
  const [fieldErrors, setFieldErrors] = useState({
    symbol: "",
    name: "",
  });

  const validateFormFields = () => {
    const symbolError = validateCurrencySymbol(form.symbol);
    const nameError = validateCurrencyName(form.name);
    setFieldErrors({ symbol: symbolError || "", name: nameError || "" });
    return !symbolError && !nameError;
  };

  const existingCodes = useMemo(
    () =>
      new Set(
        (currencies || [])
          .map((c) => String(c.code || "").trim().toUpperCase())
          .filter(Boolean),
      ),
    [currencies],
  );

  const codeSelectOptions = useMemo(() => {
    const all = getIsoCurrencyCodes();
    const available = all.filter((c) => !existingCodes.has(String(c).toUpperCase()));
    return buildCurrencyCodeOptions(available).map((o) => ({
      value: o.code,
      label: o.label,
    }));
  }, [existingCodes]);

  const openNew = () => {
    setEditingRow(null);
    setForm({
      code: "",
      symbol: "",
      name: "",
      decimal_places: "__auto__",
      format: "auto",
    });
    setFieldErrors({ symbol: "", name: "" });
    setSheetOpen(true);
  };

  const openNewWithCode = useCallback((code) => {
    const normalized = String(code || "").trim().toUpperCase();
    if (!normalized) {
      openNew();
      return;
    }
    setEditingRow(null);
    setForm({
      code: normalized,
      symbol: getCurrencySymbol(normalized) || "",
      name: getCurrencyEnglishName(normalized) || "",
      decimal_places: "__auto__",
      format: "auto",
    });
    setFieldErrors({ symbol: "", name: "" });
    setSheetOpen(true);
  }, []);

  // Deep-link from expense form: /settings/currencies?add=AED
  useEffect(() => {
    if (!router.isReady || !workspaceId || currencies == null) return;
    const raw = router.query.add;
    const code = (
      Array.isArray(raw) ? raw[0] : typeof raw === "string" ? raw : ""
    )
      .trim()
      .toUpperCase();
    if (!code || prefillHandledRef.current === code) return;
    prefillHandledRef.current = code;

    if (existingCodes.has(code)) {
      toast.success(`${code} is already enabled in this workspace.`);
    } else if (!codeSelectOptions.some((o) => o.value === code)) {
      toast.error(`${code} is not a valid ISO currency code.`);
    } else {
      openNewWithCode(code);
    }

    const nextQuery = { ...router.query };
    delete nextQuery.add;
    router.replace(
      {
        pathname: router.pathname,
        query: nextQuery,
      },
      undefined,
      { shallow: true },
    );
  }, [
    router.isReady,
    router.query.add,
    workspaceId,
    currencies,
    existingCodes,
    codeSelectOptions,
    openNewWithCode,
    router,
  ]);

  const openEdit = useCallback((row) => {
    setEditingRow(row);
    setForm({
      code: row.code,
      symbol: row.symbol || "",
      name: row.name || "",
      decimal_places:
        row.decimal_places == null || row.decimal_places === ""
          ? "__auto__"
          : String(row.decimal_places),
      format: row.format || "auto",
    });
    setFieldErrors({ symbol: "", name: "" });
    setSheetOpen(true);
  }, []);

  const handleCodePicked = (code) => {
    const sym = getCurrencySymbol(code);
    const nm = getCurrencyEnglishName(code);
    setForm((p) => ({
      ...p,
      code,
      name: nm || p.name,
      symbol: sym || p.symbol,
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!workspaceId) return;

    if (!validateFormFields()) {
      toast.error("Fix the highlighted fields before saving.");
      return;
    }

    const symbol = form.symbol.trim();
    const name = form.name.trim();

    if (editingRow) {
      setSubmitting(true);
      try {
        const payload = {
          symbol,
          name,
          format: form.format || "auto",
        };
        if (form.decimal_places && form.decimal_places !== "__auto__") {
          payload.decimal_places = parseInt(form.decimal_places, 10);
        } else {
          payload.decimal_places = null;
        }
        await apiClient.updateWorkspaceCurrency(
          workspaceId,
          editingRow.id,
          payload,
        );
        toast.success("Currency updated");
        setSheetOpen(false);
        setEditingRow(null);
        await mutate();
      } catch (err) {
        toast.error(err?.message || "Failed to update currency");
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (!form.code) {
      toast.error("Currency code is required.");
      return;
    }
    setSubmitting(true);
    try {
      const payload = {
        code: form.code,
        symbol,
        name,
        format: form.format || "auto",
      };
      if (form.decimal_places && form.decimal_places !== "__auto__") {
        payload.decimal_places = parseInt(form.decimal_places, 10);
      }
      await apiClient.createWorkspaceCurrency(workspaceId, payload);
      toast.success("Currency added");
      setSheetOpen(false);
      await mutate();
      await globalMutate(`workspace-currencies-${workspaceId}`);
    } catch (err) {
      const msg =
        err?.message ||
        (typeof err === "object" && err?.error) ||
        "Failed to add currency";
      toast.error(String(msg));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSetBase = async (id) => {
    if (!workspaceId) return;
    setSettingBaseId(id);
    try {
      await apiClient.setWorkspaceBaseCurrency(workspaceId, id);
      toast.success("Base currency updated");
      await mutate();
      await globalMutate("user-profile");
    } catch (err) {
      toast.error(err?.message || "Could not set base currency");
    } finally {
      setSettingBaseId(null);
    }
  };

  const handleDelete = async () => {
    if (!workspaceId || !deleteId) return;
    setSubmitting(true);
    try {
      await apiClient.deleteWorkspaceCurrency(workspaceId, deleteId);
      toast.success("Currency removed");
      setDeleteId(null);
      await mutate();
    } catch (err) {
      toast.error(err?.message || "Could not remove currency");
    } finally {
      setSubmitting(false);
    }
  };

  if (!userData) {
    return (
      <SettingsLayout activeSection="/settings/currencies">
        <div className="flex min-h-[50vh] items-center justify-center">
          <SectionLoader />
        </div>
      </SettingsLayout>
    );
  }

  if (!workspaceId) {
    return (
      <SettingsLayout activeSection="/settings/currencies">
        <div className="p-8 text-sm text-gray-600">No active workspace.</div>
      </SettingsLayout>
    );
  }

  const sheetTitle = editingRow ? "Edit Currency" : "New Currency";
  const sheetDescription = editingRow
    ? "Update symbol, name, decimal places, or format. Currency code cannot be changed."
    : "Pick an ISO currency (code and English name), then adjust symbol and name if needed.";

  return (
    <SettingsLayout activeSection="/settings/currencies">
      <TooltipProvider delayDuration={200}>
      <div className="mx-auto max-w-5xl px-8 py-8">
        <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="max-w-2xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h1 className="text-2xl font-semibold tracking-tight text-gray-900">
                  Currencies
                </h1>
                <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-gray-500">
                  <span>
                    Manage currencies for budgets, expenses, and reporting.
                  </span>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        className="inline-flex shrink-0 rounded-sm text-gray-400 transition-colors hover:text-gray-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-300"
                        aria-label="About workspace currencies"
                      >
                        <Info className="h-3.5 w-3.5" aria-hidden />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent
                      side="bottom"
                      align="start"
                      className="max-w-sm text-xs leading-relaxed"
                    >
                      <p>
                        The base currency is the default for budgets, expenses,
                        and reporting.{" "}
                        <Link
                          href={workspacePath(workspaceId, "/settings/general")}
                          className="font-medium underline underline-offset-2"
                        >
                          General
                        </Link>{" "}
                        shows the same base as read-only context. Exchange rates
                        are fetched from Frankfurter (ECB data) with a daily
                        cache; you can override rates on individual expenses.
                      </p>
                    </TooltipContent>
                  </Tooltip>
                </p>
              </div>
              {!isAdmin ? (
                <span className="shrink-0 rounded-full bg-gray-100 px-3 py-1 text-xs font-medium text-gray-600">
                  View only
                </span>
              ) : null}
            </div>
          </div>
          {isAdmin ? (
            <Button
              type="button"
              onClick={openNew}
              className="h-9 shrink-0 gap-2 rounded-lg px-4"
            >
              <Plus className="h-4 w-4" aria-hidden />
              New currency
            </Button>
          ) : null}
        </div>

        <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">
          {isLoading && !currencies ? (
            <div className="flex justify-center py-16">
              <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
            </div>
          ) : error ? (
            <div className="p-8 text-sm text-red-600">
              Could not load currencies.
            </div>
          ) : (
            <Table containerClassName="border-0 rounded-none">
              <TableHeader>
                <TableRow className="border-b border-gray-100 bg-gray-50/80 hover:bg-gray-50/80">
                  <TableHead className="h-12 px-5 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
                    Name
                  </TableHead>
                  <TableHead className="h-12 px-5 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
                    Symbol
                  </TableHead>
                  <TableHead className="h-12 px-5 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
                    Decimal places
                  </TableHead>
                  <TableHead className="h-12 px-5 text-right text-xs font-semibold uppercase tracking-wide text-gray-500">
                    Actions
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(currencies || []).length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={4}
                      className="py-12 text-center text-sm text-gray-500"
                    >
                      No currencies yet. Add one to get started.
                    </TableCell>
                  </TableRow>
                ) : (
                  (currencies || []).map((row) => (
                    <TableRow
                      key={row.id}
                      className="border-b border-gray-100 last:border-0 hover:bg-gray-50/60"
                    >
                      <TableCell className="px-5 py-4">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-gray-900">
                            {row.code} — {row.name}
                          </span>
                          {row.is_base ? (
                            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-800 ring-1 ring-emerald-200/80">
                              Base currency
                            </span>
                          ) : null}
                        </div>
                      </TableCell>
                      <TableCell className="px-5 py-4 text-gray-800">
                        {row.symbol}
                      </TableCell>
                      <TableCell className="px-5 py-4 text-gray-600">
                        {row.decimal_places == null ? (
                          <span className="text-gray-500">Auto</span>
                        ) : (
                          row.decimal_places
                        )}
                      </TableCell>
                      <TableCell className="px-5 py-4 text-right">
                        <div className="flex flex-wrap justify-end gap-2">
                          {isAdmin ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-8 rounded-lg border-gray-200"
                              onClick={() => openEdit(row)}
                            >
                              <Pencil className="mr-1.5 h-3.5 w-3.5" />
                              Edit
                            </Button>
                          ) : null}
                          {isAdmin && !row.is_base ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-8 rounded-lg border-gray-200"
                              disabled={!!settingBaseId}
                              onClick={() => handleSetBase(row.id)}
                            >
                              {settingBaseId === row.id ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                "Set as base"
                              )}
                            </Button>
                          ) : null}
                          {isAdmin && !row.is_base ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8 text-gray-500 hover:bg-red-50 hover:text-red-600"
                              onClick={() => setDeleteId(row.id)}
                              aria-label="Delete currency"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          ) : null}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          )}
        </div>
      </div>

      <Sheet
        open={sheetOpen}
        onOpenChange={(o) => {
          setSheetOpen(o);
          if (!o) setEditingRow(null);
        }}
      >
        <SheetContent className="flex w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-md">
          <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
            <SheetHeader className="space-y-1 border-b border-gray-200 px-6 py-5 text-left">
              <SheetTitle className="text-base font-semibold text-gray-900">
                {sheetTitle}
              </SheetTitle>
              <SheetDescription className="text-sm text-gray-500">
                {sheetDescription}
              </SheetDescription>
            </SheetHeader>
            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5">
              <div>
                <FieldLabel required>Currency code</FieldLabel>
                {editingRow ? (
                  <Input
                    readOnly
                    value={formatCurrencyCodeLabel(form.code) || form.code}
                    className="h-10 rounded-lg border-gray-200 bg-gray-50"
                  />
                ) : codeSelectOptions.length === 0 ? (
                  <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                    All available ISO currencies are already in this workspace.
                    Remove one to add a different code.
                  </p>
                ) : (
                  <SearchableSelect
                    value={form.code}
                    onValueChange={handleCodePicked}
                    options={codeSelectOptions}
                    placeholder="Select"
                    searchPlaceholder="Search"
                  />
                )}
              </div>
              <div>
                <FieldLabel required>Currency symbol</FieldLabel>
                <Input
                  value={form.symbol}
                  onChange={(e) => {
                    const symbol = e.target.value;
                    setForm((p) => ({ ...p, symbol }));
                    setFieldErrors((prev) => ({
                      ...prev,
                      symbol: validateCurrencySymbol(symbol) || "",
                    }));
                  }}
                  placeholder="e.g. ₹"
                  className="h-10 rounded-lg border-gray-200"
                  maxLength={CURRENCY_SYMBOL_MAX_LENGTH}
                  aria-invalid={Boolean(fieldErrors.symbol)}
                  required
                />
                {fieldErrors.symbol ? (
                  <p className="mt-1.5 text-sm text-red-600" role="alert">
                    {fieldErrors.symbol}
                  </p>
                ) : (
                  <p className="mt-1.5 text-xs text-gray-500">
                    Letters, numbers, or currency symbols (max{" "}
                    {CURRENCY_SYMBOL_MAX_LENGTH} characters).
                  </p>
                )}
              </div>
              <div>
                <FieldLabel required>Currency name</FieldLabel>
                <Input
                  value={form.name}
                  onChange={(e) => {
                    const name = e.target.value;
                    setForm((p) => ({ ...p, name }));
                    setFieldErrors((prev) => ({
                      ...prev,
                      name: validateCurrencyName(name) || "",
                    }));
                  }}
                  placeholder="e.g. UAE Dirham"
                  className="h-10 rounded-lg border-gray-200"
                  maxLength={CURRENCY_NAME_MAX_LENGTH}
                  aria-invalid={Boolean(fieldErrors.name)}
                  required
                />
                {fieldErrors.name ? (
                  <p className="mt-1.5 text-sm text-red-600" role="alert">
                    {fieldErrors.name}
                  </p>
                ) : null}
              </div>
              <div>
                <FieldLabel>Decimal places</FieldLabel>
                <SearchableSelect
                  value={form.decimal_places}
                  onValueChange={(v) =>
                    setForm((p) => ({ ...p, decimal_places: v }))
                  }
                  options={DECIMAL_OPTIONS}
                  placeholder="Auto"
                  searchPlaceholder="Search"
                />
              </div>
              <div>
                <FieldLabel>Format</FieldLabel>
                <Select
                  value={form.format}
                  onValueChange={(v) =>
                    setForm((p) => ({ ...p, format: v }))
                  }
                >
                  <SelectTrigger className="h-10 rounded-lg border-gray-200">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {FORMAT_OPTIONS.map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <SheetFooter className="mt-auto flex shrink-0 justify-end gap-3 border-t border-gray-200 bg-gray-50/60 px-6 py-4">
              <Button
                type="button"
                variant="outline"
                className="h-9 rounded-lg px-4"
                onClick={() => {
                  setSheetOpen(false);
                  setEditingRow(null);
                }}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={submitting}
                className="h-9 rounded-lg px-4"
              >
                {submitting ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Saving…
                  </>
                ) : editingRow ? (
                  "Save changes"
                ) : (
                  "Add currency"
                )}
              </Button>
            </SheetFooter>
          </form>
        </SheetContent>
      </Sheet>

      <DeleteDialog
        open={!!deleteId}
        onOpenChange={(open) => !open && setDeleteId(null)}
        onConfirm={handleDelete}
        title="Remove currency?"
        description="This currency will no longer appear in workspace pickers. You cannot remove the base currency."
        isLoading={submitting}
      />
      </TooltipProvider>
    </SettingsLayout>
  );
}
