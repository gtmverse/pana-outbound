import type { ReactNode } from "react";
import { useMemo } from "react";
import type { IconType } from "react-icons";
import {
  HiOutlineCalendarDays,
  HiOutlineCurrencyDollar,
  HiOutlineDocumentText,
  HiOutlineMapPin,
  HiOutlineReceiptPercent,
  HiOutlineBuildingStorefront,
  HiOutlineTag,
  HiOutlineUser,
} from "react-icons/hi2";
import Link from "next/link";
import useSWR from "swr";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/ui/user-avatar";
import EditableRecordValue from "@/components/leads/editable-record-value";
import EventRecordSelect from "@/components/events/event-record-select";
import EventRecordDateRange from "@/components/events/event-record-date-range";
import {
  RecordSidebarDetailsTitle,
  RecordSidebarShell,
} from "@/components/record-sidebar-shell";
import expenseService from "@/lib/expenseService";
import { listEventActivations } from "@/lib/eventActivationsService";
import apiClient from "@/lib/apiClient";
import { formatMoney } from "@/lib/formatMoney";
import { DualCurrencyAmount } from "@/components/expenses/DualCurrencyAmount";
import { workspacePath } from "@/lib/workspacePath";
import {
  EXPENSE_HEADER_BTN_APPROVE,
  EXPENSE_HEADER_BTN_REJECT,
  EXPENSE_SIDEBAR_BTN,
  EXPENSE_HEADER_ICON,
} from "@/lib/expense-detail-ui";
import { cn } from "@/lib/utils";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Receipt,
} from "lucide-react";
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

function ExpenseStatusBadge({ status }: { status: string }) {
  if (status === "approved") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-green-200 bg-green-50 px-2 py-0.5 text-xs font-medium text-green-700">
        <CheckCircle2 className="h-3 w-3" /> Approved
      </span>
    );
  }
  if (status === "rejected") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700">
        <AlertCircle className="h-3 w-3" /> Rejected
      </span>
    );
  }
  if (status === "pending") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">
        <Clock className="h-3 w-3" /> Pending
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-[#e5e7eb] bg-gray-50 px-2 py-0.5 text-xs font-medium text-gray-600">
      <Clock className="h-3 w-3" /> Draft
    </span>
  );
}

function calcTaxTotal(amount: number, taxes: any[]) {
  return (taxes || []).reduce(
    (a: number, t: any) => a + (amount * (parseFloat(t.rate) || 0)) / 100,
    0,
  );
}

interface ExpenseRecordSidebarProps {
  expense: any;
  workspaceId: string;
  workspaceCurrency: string;
  canEdit?: boolean;
  canReview?: boolean;
  onExpenseUpdate?: (expense: any) => void;
  onApprove?: () => void;
  onReject?: () => void;
}

export default function ExpenseRecordSidebar({
  expense,
  workspaceId,
  workspaceCurrency,
  canEdit = false,
  canReview = false,
  onExpenseUpdate,
  onApprove,
  onReject,
}: ExpenseRecordSidebarProps) {
  const cur = expense.currency || workspaceCurrency;
  const amount = parseFloat(expense.amount) || 0;
  const effectiveBase =
    expense.effective_amount_base != null
      ? Number(expense.effective_amount_base)
      : expense.amount_base != null
        ? Number(expense.amount_base)
        : null;
  const totalWithTax = amount + calcTaxTotal(amount, expense.taxes);

  const { data: categoriesData, isLoading: categoriesLoading } = useSWR(
    workspaceId ? `expense-categories-sidebar-${workspaceId}` : null,
    () => expenseService.getCategories(workspaceId),
  );

  const { data: eventsData, isLoading: eventsLoading } = useSWR(
    workspaceId ? `events-sidebar-${workspaceId}` : null,
    () =>
      apiClient.get(`/v1/${workspaceId}/events/`, {
        params: { page_size: 500 },
      }),
  );

  const eventId = expense.event ? String(expense.event) : null;
  const { data: activationsData, isLoading: activationsLoading } = useSWR(
    workspaceId && eventId
      ? ["expense-sidebar-activations", workspaceId, eventId]
      : null,
    () => listEventActivations(workspaceId, eventId),
  );

  const { data: currenciesData, isLoading: currenciesLoading } = useSWR(
    workspaceId ? `workspace-currencies-sidebar-${workspaceId}` : null,
    () => apiClient.getWorkspaceCurrencies(workspaceId),
  );

  const categoryOptions = useMemo(() => {
    const rows = Array.isArray(categoriesData)
      ? categoriesData
      : categoriesData?.results || [];
    return rows.map((cat: any) => ({
      value: String(cat.id),
      label: cat.name,
    }));
  }, [categoriesData]);

  const eventOptions = useMemo(() => {
    const rows = Array.isArray(eventsData)
      ? eventsData
      : eventsData?.results || [];
    return rows.map((ev: any) => ({
      value: String(ev.id),
      label: ev.name || "Event",
    }));
  }, [eventsData]);

  const activationOptions = useMemo(() => {
    const rows = Array.isArray(activationsData) ? activationsData : [];
    return rows.map((row: any) => ({
      value: String(row.id),
      label: row.touchpoint_type_name
        ? `${row.name} · ${row.touchpoint_type_name}`
        : row.name || "Activity",
    }));
  }, [activationsData]);

  const currencyOptions = useMemo(() => {
    const rows = Array.isArray(currenciesData) ? currenciesData : [];
    const codes =
      rows.length > 0
        ? rows.map((c: any) => c.code?.toUpperCase()).filter(Boolean)
        : [cur.toUpperCase()];
    return codes.map((code: string) => ({ value: code, label: code }));
  }, [currenciesData, cur]);

  const patchExpense = async (payload: Record<string, unknown>) => {
    try {
      const wasApproved = expense.status === "approved";
      const updated = await expenseService.updateExpense(
        workspaceId,
        expense.id,
        payload,
      );
      onExpenseUpdate?.(updated);
      if (wasApproved && updated?.status === "draft") {
        toast.success("Saved — set to draft; approve again when ready");
      } else {
        toast.success("Saved");
      }
      return updated;
    } catch (err: any) {
      toast.error(err?.message || "Failed to save");
      throw err;
    }
  };

  return (
    <RecordSidebarShell className="lg:overflow-y-auto">
      <div className="flex min-h-10 items-center gap-3 border-b border-[rgb(242,239,237)] px-4 pb-2 pt-[7px]">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[rgb(242,239,237)] bg-gray-50">
          <Receipt className="h-5 w-5 text-gray-400" aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-gray-900">
              {expense.name || "Expense"}
            </h2>
            <ExpenseStatusBadge status={expense.status} />
          </div>
          <div className="mt-0.5">
            <DualCurrencyAmount
              originalAmount={amount}
              originalCurrency={cur}
              baseAmount={effectiveBase}
              baseCurrency={workspaceCurrency}
              unconverted={
                effectiveBase == null &&
                cur.toUpperCase() !== workspaceCurrency.toUpperCase()
              }
              primaryClassName="text-xs text-gray-500"
            />
          </div>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        <RecordSidebarDetailsTitle />
        <div>
          <RecordDetailRow icon={HiOutlineDocumentText} label="Name">
            <EditableRecordValue
              value={expense.name || ""}
              canEdit={canEdit}
              isEmpty={!expense.name}
              emptyLabel="Set name…"
              onSave={(next) => patchExpense({ name: next })}
            />
          </RecordDetailRow>

          <RecordDetailRow icon={HiOutlineCurrencyDollar} label="Amount">
            <div className="space-y-1">
              <EditableRecordValue
                value={Number.isFinite(amount) ? String(amount) : ""}
                canEdit={canEdit}
                isEmpty={!Number.isFinite(amount)}
                emptyLabel="Set amount…"
                prefix={
                  <span className="shrink-0 text-xs font-medium text-gray-500">
                    {cur}
                  </span>
                }
                onSave={async (next) => {
                  const parsed = parseFloat(next.replace(/,/g, ""));
                  if (Number.isNaN(parsed) || parsed < 0) {
                    toast.error("Enter a valid amount");
                    throw new Error("invalid amount");
                  }
                  await patchExpense({ amount: parsed });
                }}
              />
              {cur.toUpperCase() !== workspaceCurrency.toUpperCase() ? (
                <DualCurrencyAmount
                  originalAmount={amount}
                  originalCurrency={cur}
                  baseAmount={effectiveBase}
                  baseCurrency={workspaceCurrency}
                  unconverted={effectiveBase == null}
                  secondaryClassName="text-[11px]"
                />
              ) : null}
            </div>
          </RecordDetailRow>

          <RecordDetailRow icon={HiOutlineReceiptPercent} label="Total w/ tax">
            <span>{formatMoney(totalWithTax, cur)}</span>
          </RecordDetailRow>

          <RecordDetailRow icon={HiOutlineTag} label="Category">
            <EventRecordSelect
              value={expense.category ? String(expense.category) : null}
              displayLabel={expense.category_name}
              options={categoryOptions}
              canEdit={canEdit}
              isLoading={categoriesLoading}
              emptyLabel="No category"
              onSave={(next) => patchExpense({ category: next })}
            />
          </RecordDetailRow>

          <RecordDetailRow icon={HiOutlineCalendarDays} label="Period">
            <EventRecordDateRange
              startDate={expense.spent_from}
              endDate={expense.spent_to}
              canEdit={canEdit}
              onSave={async ({ start_date, end_date }) => {
                if (
                  start_date &&
                  end_date &&
                  start_date > end_date
                ) {
                  toast.error("'From' date must be before 'To' date");
                  throw new Error("invalid date range");
                }
                await patchExpense({
                  spent_from: start_date,
                  spent_to: end_date,
                });
              }}
            />
          </RecordDetailRow>

          <RecordDetailRow icon={HiOutlineMapPin} label="Event">
            {canEdit ? (
              <EventRecordSelect
                value={expense.event ? String(expense.event) : null}
                displayLabel={expense.event_title}
                options={eventOptions}
                canEdit={canEdit}
                isLoading={eventsLoading}
                emptyLabel="No event"
                onSave={async (next) => {
                  await patchExpense({
                    event: next,
                    ...(next !== (expense.event ? String(expense.event) : null)
                      ? { activation: null }
                      : {}),
                  });
                }}
              />
            ) : expense.event && expense.event_title ? (
              <Link
                href={workspacePath(workspaceId, `/${expense.event}`)}
                className="truncate text-[#8061FF] hover:underline"
              >
                {expense.event_title}
              </Link>
            ) : (
              <span className="text-gray-400">—</span>
            )}
          </RecordDetailRow>

          {eventId ? (
            <RecordDetailRow icon={HiOutlineBuildingStorefront} label="Activity">
              <EventRecordSelect
                value={expense.activation ? String(expense.activation) : null}
                displayLabel={expense.activation_name}
                options={activationOptions}
                canEdit={canEdit}
                isLoading={activationsLoading}
                emptyLabel="No activity"
                onSave={(next) => patchExpense({ activation: next })}
              />
            </RecordDetailRow>
          ) : null}

          <RecordDetailRow icon={HiOutlineUser} label="Created by">
            {expense.created_by_name ? (
              <span className="inline-flex min-w-0 items-center gap-2">
                <UserAvatar
                  name={expense.created_by_name}
                  email={expense.created_by_email}
                  toneSeed={
                    expense.created_by_email || expense.created_by_name
                  }
                  src={expense.created_by_avatar_url}
                  size="xs"
                  className="shrink-0"
                />
                <span className="truncate">{expense.created_by_name}</span>
              </span>
            ) : (
              <span className="text-gray-400">—</span>
            )}
          </RecordDetailRow>

          {expense.approved_by_name ? (
            <RecordDetailRow icon={HiOutlineUser} label="Approved by">
              <span className="truncate">{expense.approved_by_name}</span>
            </RecordDetailRow>
          ) : null}

          <RecordDetailRow icon={HiOutlineCurrencyDollar} label="Currency">
            <EventRecordSelect
              value={cur.toUpperCase()}
              displayLabel={cur.toUpperCase()}
              options={currencyOptions}
              canEdit={canEdit}
              isLoading={currenciesLoading}
              emptyLabel={workspaceCurrency}
              onSave={(next) =>
                patchExpense({ currency: next || workspaceCurrency })
              }
            />
          </RecordDetailRow>
        </div>
      </div>

      {canReview && onApprove && onReject ? (
        <div className="shrink-0 border-t border-[rgb(242,239,237)] px-4 py-3">
          <div className="flex gap-2">
            <Button
              type="button"
              className={cn(EXPENSE_SIDEBAR_BTN, EXPENSE_HEADER_BTN_APPROVE)}
              onClick={onApprove}
            >
              <CheckCircle2 className={EXPENSE_HEADER_ICON} />
              Approve
            </Button>
            <Button
              type="button"
              variant="outline"
              className={cn(EXPENSE_SIDEBAR_BTN, EXPENSE_HEADER_BTN_REJECT)}
              onClick={onReject}
            >
              <AlertCircle className={EXPENSE_HEADER_ICON} />
              Reject
            </Button>
          </div>
        </div>
      ) : null}
    </RecordSidebarShell>
  );
}
