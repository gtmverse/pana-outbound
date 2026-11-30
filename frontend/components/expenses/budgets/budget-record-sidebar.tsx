// @ts-nocheck
import type { ReactNode } from "react";
import { useMemo } from "react";
import type { IconType } from "react-icons";
import {
  HiOutlineCalendarDays,
  HiOutlineCurrencyDollar,
  HiOutlineDocumentText,
  HiOutlineMapPin,
  HiOutlineUser,
} from "react-icons/hi2";
import Link from "next/link";
import useSWR from "swr";
import EditableRecordValue from "@/components/leads/editable-record-value";
import EventRecordMultiline from "@/components/events/event-record-multiline";
import EventRecordSelect from "@/components/events/event-record-select";
import expenseService from "@/lib/expenseService";
import apiClient from "@/lib/apiClient";
import { formatMoney } from "@/lib/formatMoney";
import { resolveBudgetCurrencyView } from "@/lib/budgetCurrencyDisplay";
import {
  BaseCurrencyAmount,
  DualCurrencyAmount,
} from "@/components/expenses/DualCurrencyAmount";
import { workspacePath } from "@/lib/workspacePath";
import { getBudgetHealth } from "@/lib/budget-health";
import {
  RecordSidebarDetailsTitle,
  RecordSidebarShell,
} from "@/components/record-sidebar-shell";
import { cn } from "@/lib/utils";
import { PiggyBank } from "lucide-react";
import toast from "react-hot-toast";

function RecordDetailRow({
  icon: Icon,
  label,
  children,
  valueClassName,
}: {
  icon: IconType;
  label: string;
  children: ReactNode;
  valueClassName?: string;
}) {
  return (
    <div className="grid grid-cols-[1rem_6.75rem_minmax(0,1fr)] items-start gap-x-2 py-1">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" aria-hidden />
      <span className="truncate pt-0.5 text-sm text-gray-500" title={label}>
        {label}
      </span>
      <div className={cn("min-w-0 text-sm text-gray-900", valueClassName)}>
        {children}
      </div>
    </div>
  );
}

function utilizationTextClass(utilization: number) {
  if (utilization >= 100) return "text-red-600";
  if (utilization >= 80) return "text-amber-600";
  return "text-emerald-600";
}

interface BudgetRecordSidebarProps {
  budget: any;
  workspaceId: string;
  workspaceCurrency?: string;
  canEdit?: boolean;
  onBudgetUpdate?: (budget: any) => void;
}

export default function BudgetRecordSidebar({
  budget,
  workspaceId,
  workspaceCurrency,
  canEdit = false,
  onBudgetUpdate,
}: BudgetRecordSidebarProps) {
  const utilization = Number(budget.budget_utilization) || 0;
  const health = getBudgetHealth(utilization);
  const currencyView = resolveBudgetCurrencyView(budget, workspaceCurrency);
  const cur = currencyView.originalCurrency;
  const total = currencyView.allocatedOriginal;
  const currentEventId = budget.event ? String(budget.event) : null;

  const { data: eventsData, isLoading: eventsLoading } = useSWR(
    workspaceId ? `budget-sidebar-events-${workspaceId}` : null,
    () =>
      apiClient.get(`/v1/${workspaceId}/events/`, {
        params: { page_size: 500 },
      }),
  );

  const { data: linkedEventIds = [], isLoading: linkedEventsLoading } = useSWR(
    workspaceId ? `budget-linked-events-${workspaceId}` : null,
    () => expenseService.getBudgetLinkedEventIds(workspaceId),
  );

  const { data: currenciesData, isLoading: currenciesLoading } = useSWR(
    workspaceId ? `budget-sidebar-currencies-${workspaceId}` : null,
    () => apiClient.getWorkspaceCurrencies(workspaceId),
  );

  const currencyCatalog = useMemo(() => {
    const rows = Array.isArray(currenciesData) ? currenciesData : [];
    return rows.map((row: any) => ({
      code: row.code,
      symbol: row.symbol,
      format: row.format,
      decimal_places: row.decimal_places,
    }));
  }, [currenciesData]);

  const eventOptions = useMemo(() => {
    const rows = Array.isArray(eventsData)
      ? eventsData
      : eventsData?.results || [];
    const linked = new Set(linkedEventIds.map(String));
    return rows
      .filter((ev: any) => {
        const id = String(ev.id);
        return id === currentEventId || !linked.has(id);
      })
      .map((ev: any) => ({
        value: String(ev.id),
        label: ev.name || "Event",
      }));
  }, [eventsData, linkedEventIds, currentEventId]);

  const currencyOptions = useMemo(() => {
    const rows = Array.isArray(currenciesData) ? currenciesData : [];
    const codes =
      rows.length > 0
        ? rows.map((c: any) => c.code?.toUpperCase()).filter(Boolean)
        : [cur.toUpperCase(), (workspaceCurrency || "USD").toUpperCase()];
    const unique = [...new Set(codes)];
    return unique.map((code) => ({ value: code, label: code }));
  }, [currenciesData, cur, workspaceCurrency]);

  const patchBudget = async (payload: Record<string, unknown>) => {
    try {
      const updated = await expenseService.updateBudget(
        workspaceId,
        budget.id,
        payload,
      );
      onBudgetUpdate?.(updated);
      toast.success("Saved");
      return updated;
    } catch (err: any) {
      toast.error(err?.message || "Failed to save");
      throw err;
    }
  };

  const displayTitle =
    budget.title || budget.event_title || "Untitled budget";

  const formattedTotal = formatMoney(total, cur, currencyCatalog);

  return (
    <RecordSidebarShell className="lg:overflow-y-auto">
      <div className="flex min-h-10 items-center gap-3 border-b border-[rgb(242,239,237)] px-4 pb-2 pt-[7px]">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[rgb(242,239,237)] bg-gray-50">
          <PiggyBank className="h-5 w-5 text-gray-400" aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-gray-900">
              {displayTitle}
            </h2>
            <span
              className={cn(
                "inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium",
                health.color,
              )}
            >
              <span className={cn("h-1.5 w-1.5 rounded-full", health.dot)} />
              {health.label}
            </span>
          </div>
          <div className="mt-0.5">
            <DualCurrencyAmount
              originalAmount={total}
              originalCurrency={cur}
              baseAmount={currencyView.allocatedBase}
              baseCurrency={currencyView.baseCurrency}
              unconverted={currencyView.allocatedUnconverted}
              primaryClassName="text-xs text-gray-500"
            />
          </div>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        <RecordSidebarDetailsTitle />
        <div>
          <RecordDetailRow icon={HiOutlineDocumentText} label="Title">
            <EditableRecordValue
              value={budget.title || ""}
              canEdit={canEdit}
              isEmpty={!budget.title}
              emptyLabel="Set title…"
              onSave={(next) => patchBudget({ title: next })}
            />
          </RecordDetailRow>

          <RecordDetailRow icon={HiOutlineDocumentText} label="Description">
            <EventRecordMultiline
              value={budget.description || ""}
              canEdit={canEdit}
              isEmpty={!budget.description}
              emptyLabel="Set description…"
              onSave={(next) => patchBudget({ description: next })}
            />
          </RecordDetailRow>

          <RecordDetailRow icon={HiOutlineCurrencyDollar} label="Total budget">
            <EditableRecordValue
              value={formattedTotal}
              copyValue={formattedTotal}
              canEdit={canEdit}
              isEmpty={!total}
              emptyLabel="Set amount…"
              onSave={async (next) => {
                const parsed = parseFloat(next.replace(/[^0-9.-]/g, ""));
                if (Number.isNaN(parsed) || parsed <= 0) {
                  toast.error("Enter a valid budget amount");
                  throw new Error("invalid");
                }
                await patchBudget({ total_budget: parsed });
              }}
            />
          </RecordDetailRow>

          {currencyView.currenciesDiffer ? (
            <RecordDetailRow icon={HiOutlineCurrencyDollar} label="In base">
              <DualCurrencyAmount
                originalAmount={total}
                originalCurrency={cur}
                baseAmount={currencyView.allocatedBase}
                baseCurrency={currencyView.baseCurrency}
                unconverted={currencyView.allocatedUnconverted}
              />
            </RecordDetailRow>
          ) : null}

          <RecordDetailRow icon={HiOutlineCurrencyDollar} label="Spent">
            <BaseCurrencyAmount
              amount={currencyView.spentBase}
              baseCurrency={currencyView.baseCurrency}
              className="font-medium"
            />
          </RecordDetailRow>

          <RecordDetailRow icon={HiOutlineCurrencyDollar} label="Committed">
            <BaseCurrencyAmount
              amount={currencyView.committedBase}
              baseCurrency={currencyView.baseCurrency}
            />
          </RecordDetailRow>

          <RecordDetailRow icon={HiOutlineCurrencyDollar} label="Remaining">
            <BaseCurrencyAmount
              amount={currencyView.remainingBase}
              baseCurrency={currencyView.baseCurrency}
              className="font-semibold text-gray-900"
            />
          </RecordDetailRow>

          {budget.has_unconverted ? (
            <p className="py-1 text-xs text-amber-700">
              Some expenses need an exchange rate and are excluded from totals.
            </p>
          ) : null}

          <RecordDetailRow icon={HiOutlineMapPin} label="Event">
            {canEdit ? (
              <EventRecordSelect
                value={currentEventId}
                displayLabel={budget.event_title}
                options={eventOptions}
                canEdit={canEdit}
                isLoading={eventsLoading || linkedEventsLoading}
                emptyLabel="Select event"
                onSave={async (next) => {
                  if (!next || next === currentEventId) return;
                  await patchBudget({ event: next });
                }}
              />
            ) : budget.event && budget.event_title ? (
              <Link
                href={workspacePath(workspaceId, `/${budget.event}`)}
                className="truncate text-[#8061FF] hover:underline"
              >
                {budget.event_title}
              </Link>
            ) : (
              <span className="text-gray-400">—</span>
            )}
          </RecordDetailRow>

          <RecordDetailRow icon={HiOutlineCalendarDays} label="Utilization">
            <div className="space-y-1.5 pt-0.5">
              <div className="flex items-center gap-3">
                <div className="relative h-2.5 min-w-[5rem] flex-1 overflow-hidden rounded-full bg-gray-100 ring-1 ring-inset ring-gray-200/80">
                  <div
                    className={cn(
                      "h-full rounded-full transition-[width] duration-500 ease-out",
                      health.bar,
                    )}
                    style={{ width: `${Math.min(utilization, 100)}%` }}
                  />
                </div>
                <span
                  className={cn(
                    "shrink-0 text-xs font-semibold tabular-nums",
                    utilizationTextClass(utilization),
                  )}
                >
                  {utilization.toFixed(0)}%
                </span>
              </div>
              <p className="text-[11px] text-gray-500">{health.label}</p>
            </div>
          </RecordDetailRow>

          {budget.created_by_name ? (
            <RecordDetailRow icon={HiOutlineUser} label="Created by">
              <span className="truncate">{budget.created_by_name}</span>
            </RecordDetailRow>
          ) : null}

          <RecordDetailRow icon={HiOutlineCurrencyDollar} label="Currency">
            {canEdit ? (
              <EventRecordSelect
                value={cur.toUpperCase()}
                displayLabel={cur.toUpperCase()}
                options={currencyOptions}
                canEdit={canEdit}
                isLoading={currenciesLoading}
                emptyLabel={workspaceCurrency || "USD"}
                onSave={(next) =>
                  patchBudget({
                    currency: (next || workspaceCurrency || "USD").toUpperCase(),
                  })
                }
              />
            ) : (
              <span>
                {cur}
                {currencyView.currenciesDiffer ? (
                  <span className="ml-1 text-xs text-muted-foreground">
                    (totals in {currencyView.baseCurrency})
                  </span>
                ) : null}
              </span>
            )}
          </RecordDetailRow>
        </div>
      </div>
    </RecordSidebarShell>
  );
}
