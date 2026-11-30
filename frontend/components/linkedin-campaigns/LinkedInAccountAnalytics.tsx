// @ts-nocheck
import { useState, useMemo } from "react";
import useSWR from "swr";
import {
  Users,
  Send,
  UserPlus,
  Mail,
  Clock,
  AlertTriangle,
  CheckCircle2,
  SkipForward,
  Search,
  RotateCcw,
  Linkedin,
} from "lucide-react";
import { apiClient } from "@/lib/apiClient";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  DEFAULT_PAGE_SIZE,
  TableListPagination,
} from "@/components/ui/table-list-pagination";
import { cn } from "@/lib/utils";

const ACTION_ROWS = [
  { key: "direct_message", label: "Direct Messages", Icon: Send, tone: "text-sky-500" },
  { key: "connection_request", label: "Connection Requests", Icon: UserPlus, tone: "text-orange-500" },
  { key: "inmail", label: "InMails", Icon: Mail, tone: "text-violet-500" },
];

const ACTION_FILTERS = [
  { value: "all", label: "All actions" },
  { value: "direct_message", label: "Direct Message" },
  { value: "connection_request", label: "Connection Request" },
  { value: "inmail", label: "InMail" },
  { value: "other", label: "Other" },
];

const STATUS_FILTERS = [
  { value: "all", label: "All" },
  { value: "pending", label: "Pending" },
  { value: "sent", label: "Sent" },
  { value: "failed", label: "Failed" },
  { value: "skipped", label: "Skipped" },
];


function formatDateTime(value) {
  if (!value) return "—";
  try {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return "—";
    return d.toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
    });
  } catch (_) {
    return "—";
  }
}

function formatErrorReason(msg) {
  if (!msg || typeof msg !== "string") return msg;
  const match = msg.match(/['"]message['"]\s*:\s*(['"])(.*?)\1/);
  if (match && match[2]) {
    return match[2];
  }
  return msg;
}

function TaskStatusBadge({ status }) {
  const map = {
    sent: {
      label: "Sent",
      Icon: CheckCircle2,
      cls: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-900",
    },
    pending: {
      label: "Pending",
      Icon: Clock,
      cls: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-900",
    },
    failed: {
      label: "Failed",
      Icon: AlertTriangle,
      cls: "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-900",
    },
    skipped: {
      label: "Skipped",
      Icon: SkipForward,
      cls: "bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
    },
  };
  const conf = map[status] || {
    label: status || "—",
    Icon: Clock,
    cls: "bg-slate-100 text-slate-600 border-slate-200",
  };
  const { Icon } = conf;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold",
        conf.cls,
      )}
    >
      <Icon className="h-3 w-3" /> {conf.label}
    </span>
  );
}

function AccountCard({ account, isSelected, onSelect }) {
  const totals = account.totals || {};
  const tasks = account.tasks || {};
  const accountKey = account.connection_id || "unassigned";

  return (
    <button
      type="button"
      onClick={() => onSelect(isSelected ? null : accountKey)}
      className={cn(
        "w-full rounded-xl border bg-card p-4 text-left shadow-2xs transition-all hover:border-orange-300 hover:shadow-sm",
        isSelected ? "border-orange-500 ring-2 ring-orange-500/20" : "border-border",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <Linkedin className="h-3.5 w-3.5 shrink-0 text-[#0A66C2]" />
            <p className="truncate text-sm font-bold text-foreground">{account.label}</p>
          </div>
          {account.linkedin_username ? (
            <p className="truncate text-xs text-muted-foreground">@{account.linkedin_username}</p>
          ) : null}
        </div>
        {account.account_status ? (
          <span
            className={cn(
              "shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider",
              account.account_status === "connected"
                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                : "border-amber-200 bg-amber-50 text-amber-700",
            )}
          >
            {account.account_status}
          </span>
        ) : null}
      </div>

      <div className="mt-3 flex items-baseline gap-2">
        <span className="text-2xl font-bold text-foreground">{account.leads_assigned ?? 0}</span>
        <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground">
          <Users className="h-3.5 w-3.5" /> leads assigned
        </span>
      </div>

      <div className="mt-3 space-y-1.5 border-t border-border pt-3">
        <div className="grid grid-cols-[1fr_auto_auto] items-center gap-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          <span>Action</span>
          <span className="w-14 text-right">Assigned</span>
          <span className="w-10 text-right">Sent</span>
        </div>
        {ACTION_ROWS.map(({ key, label, Icon, tone }) => {
          const row = tasks[key] || {};
          return (
            <div
              key={key}
              className="grid grid-cols-[1fr_auto_auto] items-center gap-2 text-xs text-foreground"
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <Icon className={cn("h-3.5 w-3.5 shrink-0", tone)} />
                <span className="truncate">{label}</span>
              </span>
              <span className="w-14 text-right font-semibold tabular-nums">{row.assigned ?? 0}</span>
              <span className="w-10 text-right font-semibold tabular-nums text-emerald-600">
                {row.sent ?? 0}
              </span>
            </div>
          );
        })}
      </div>

      <div className="mt-3 flex items-center gap-3 border-t border-border pt-3 text-xs">
        <span className="inline-flex items-center gap-1 font-semibold text-amber-600">
          <Clock className="h-3.5 w-3.5" /> {totals.pending ?? 0} pending
        </span>
        <span className="inline-flex items-center gap-1 font-semibold text-rose-600">
          <AlertTriangle className="h-3.5 w-3.5" /> {totals.failed ?? 0} failed
        </span>
      </div>
    </button>
  );
}

export function LinkedInAccountAnalytics({ workspaceId, sequenceId }) {
  const [selectedAccount, setSelectedAccount] = useState(null);
  const [statusFilter, setStatusFilter] = useState("all");
  const [actionFilter, setActionFilter] = useState("all");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);

  const canFetch = Boolean(workspaceId && sequenceId);

  const { data: statsData, isLoading: statsLoading } = useSWR(
    canFetch ? `li-account-stats-${workspaceId}-${sequenceId}` : null,
    () =>
      apiClient.get(
        `/v1/${workspaceId}/linkedin-sequences/${sequenceId}/account-stats/`,
      ),
    { refreshInterval: 15000 },
  );

  const taskQuery = useMemo(() => {
    const params = new URLSearchParams({
      page: String(page),
      page_size: String(pageSize),
    });
    if (selectedAccount) params.set("connection_id", selectedAccount);
    if (statusFilter !== "all") params.set("status", statusFilter);
    if (actionFilter !== "all") params.set("action", actionFilter);
    if (search.trim()) params.set("search", search.trim());
    return params.toString();
  }, [page, pageSize, selectedAccount, statusFilter, actionFilter, search]);

  const { data: tasksData, isLoading: tasksLoading } = useSWR(
    canFetch ? `li-tasks-${workspaceId}-${sequenceId}-${taskQuery}` : null,
    () =>
      apiClient.get(
        `/v1/${workspaceId}/linkedin-sequences/${sequenceId}/tasks/?${taskQuery}`,
      ),
    { refreshInterval: 15000, keepPreviousData: true },
  );

  const accounts = statsData?.accounts || [];
  const unassigned = statsData?.unassigned;
  const accountCards = unassigned ? [...accounts, unassigned] : accounts;
  const totals = statsData?.totals || {};

  const tasks = tasksData?.results || [];
  const totalTasks = tasksData?.count ?? 0;
  const totalPages = tasksData?.total_pages ?? 1;
  const statusCounts = tasksData?.status_counts || {};

  // Any filter change invalidates the current page number — page 4 of an
  // unfiltered list is rarely page 4 of the filtered one.
  const applyFilter = (setter) => (value) => {
    setter(value);
    setPage(1);
  };

  const resetFilters = () => {
    setSelectedAccount(null);
    setStatusFilter("all");
    setActionFilter("all");
    setSearchInput("");
    setSearch("");
    setPage(1);
  };

  const hasFilters =
    Boolean(selectedAccount) ||
    statusFilter !== "all" ||
    actionFilter !== "all" ||
    Boolean(search.trim());

  const rangeStart = totalTasks === 0 ? 0 : (page - 1) * pageSize + 1;
  const rangeEnd = Math.min(page * pageSize, totalTasks);

  return (
    <div className="space-y-6">
      {/* LinkedIn account-wise stats */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-foreground">LinkedIn Account Performance</h3>
            <p className="text-xs text-muted-foreground">
              Leads and tasks assigned to each connected LinkedIn account in this campaign.
              Click an account to filter the activity table below.
            </p>
          </div>
          {statsData ? (
            <p className="text-xs font-medium text-muted-foreground">
              {totals.accounts_count ?? accounts.length} account
              {(totals.accounts_count ?? accounts.length) === 1 ? "" : "s"} ·{" "}
              {totals.leads_assigned ?? 0} leads ·{" "}
              {totals.tasks?.assigned ?? 0} tasks
            </p>
          ) : null}
        </div>

        {statsLoading && !statsData ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-56 animate-pulse rounded-xl border border-border bg-muted/40" />
            ))}
          </div>
        ) : accountCards.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-card p-8 text-center">
            <Linkedin className="mx-auto h-6 w-6 text-muted-foreground" />
            <p className="mt-2 text-sm font-semibold text-foreground">
              No LinkedIn account assigned yet
            </p>
            <p className="text-xs text-muted-foreground">
              Pick sender accounts under Settings, then launch the campaign to see per-account stats.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {accountCards.map((account) => {
              const key = account.connection_id || "unassigned";
              return (
                <AccountCard
                  key={key}
                  account={account}
                  isSelected={selectedAccount === key}
                  onSelect={applyFilter(setSelectedAccount)}
                />
              );
            })}
          </div>
        )}
      </div>

      {/* Task / activity table */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-foreground">Scheduled & Completed Tasks</h3>
            <p className="text-xs text-muted-foreground">
              Every action this campaign has taken or has queued, per lead and LinkedIn account.
            </p>
          </div>
          {hasFilters ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={resetFilters}
              className="h-8 gap-1.5 text-xs font-semibold text-muted-foreground"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Clear filters
            </Button>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  setSearch(searchInput);
                  setPage(1);
                }
              }}
              onBlur={() => {
                if (searchInput !== search) {
                  setSearch(searchInput);
                  setPage(1);
                }
              }}
              placeholder="Search lead, company or LinkedIn account…"
              className="h-9 pl-9 text-sm"
            />
          </div>

          <select
            value={actionFilter}
            onChange={(e) => applyFilter(setActionFilter)(e.target.value)}
            className="h-9 rounded-lg border border-border bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-orange-500/40"
          >
            {ACTION_FILTERS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <div className="flex flex-wrap items-center gap-1.5">
            {STATUS_FILTERS.map((opt) => {
              const count = opt.value === "all" ? null : statusCounts[opt.value];
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => applyFilter(setStatusFilter)(opt.value)}
                  className={cn(
                    "rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors",
                    statusFilter === opt.value
                      ? "border-orange-500 bg-orange-500 text-white"
                      : "border-border bg-card text-muted-foreground hover:text-foreground",
                  )}
                >
                  {opt.label}
                  {count !== null && count !== undefined ? (
                    <span className="ml-1 tabular-nums opacity-80">{count}</span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>

        <div className="overflow-hidden rounded-xl border border-border bg-card">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/40 text-left">
                  <th className="w-14 px-4 py-2.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    Task
                  </th>
                  <th className="px-4 py-2.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    Lead
                  </th>
                  <th className="px-4 py-2.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    LinkedIn Account
                  </th>
                  <th className="px-4 py-2.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    Action
                  </th>
                  <th className="px-4 py-2.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    Scheduled Time
                  </th>
                  <th className="px-4 py-2.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    Sent Time
                  </th>
                  <th className="px-4 py-2.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    Status
                  </th>
                </tr>
              </thead>
              <tbody>
                {tasksLoading && tasks.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-sm text-muted-foreground">
                      Loading tasks…
                    </td>
                  </tr>
                ) : tasks.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center">
                      <p className="text-sm font-semibold text-foreground">No tasks yet</p>
                      <p className="text-xs text-muted-foreground">
                        {hasFilters
                          ? "No task matches the current filters."
                          : "Tasks appear here once the campaign is launched and steps are scheduled."}
                      </p>
                    </td>
                  </tr>
                ) : (
                  tasks.map((task) => (
                    <tr
                      key={task.id}
                      className="border-b border-border last:border-0 hover:bg-muted/30"
                    >
                      <td className="px-4 py-3 text-xs font-semibold tabular-nums text-muted-foreground">
                        {task.task_number}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-foreground">{task.lead_name}</p>
                        {task.lead_company ? (
                          <p className="text-xs text-muted-foreground">{task.lead_company}</p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center gap-1.5">
                          <Linkedin className="h-3.5 w-3.5 shrink-0 text-[#0A66C2]" />
                          <span className="text-foreground">{task.account_label}</span>
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <p className="text-foreground">{task.action_label}</p>
                        {task.step_order ? (
                          <p className="text-xs text-muted-foreground">{`Step ${task.step_order}`}</p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 text-xs text-muted-foreground">
                        {formatDateTime(task.scheduled_at)}
                      </td>
                      <td className="px-4 py-3 text-xs text-muted-foreground">
                        {formatDateTime(task.sent_at)}
                      </td>
                      <td className="px-4 py-3">
                        <TaskStatusBadge status={task.status} />
                        {task.status === "failed" && task.error_message ? (
                          <p
                            className="mt-1 max-w-[220px] truncate text-[11px] text-rose-600"
                            title={formatErrorReason(task.error_message)}
                          >
                            {formatErrorReason(task.error_message)}
                          </p>
                        ) : null}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="border-t border-border px-4 py-2.5">
            <TableListPagination
              rangeStart={rangeStart}
              rangeEnd={rangeEnd}
              totalCount={totalTasks}
              itemLabel="tasks"
              loading={tasksLoading && tasks.length === 0}
              prevDisabled={page <= 1}
              nextDisabled={page >= totalPages}
              onPrevPage={() => setPage((p) => Math.max(1, p - 1))}
              onNextPage={() => setPage((p) => Math.min(totalPages, p + 1))}
              pageSize={pageSize}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setPage(1);
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

export default LinkedInAccountAnalytics;
