// @ts-nocheck
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/router";
import useSWR, { mutate as globalMutate } from "swr";
import { Loader2, Search, Trash2 } from "lucide-react";
import PlatformLayout from "@/components/platform/platform-layout";
import PlatformRouteGuard from "@/components/platform/platform-route-guard";
import { DeleteWorkspaceDialog } from "@/components/platform/delete-workspace-dialog";
import apiClient from "@/lib/apiClient";
import { canAccess } from "@/lib/platform/navAccess";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const LEDGER_PAGE_SIZE = 25;

function formatCredits(value) {
  if (value === null || value === undefined || value === "") return "0";
  const num = Number(value);
  if (Number.isNaN(num)) return String(value);
  return num.toLocaleString(undefined, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 4,
  });
}

function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString();
}

function dash(value) {
  return value ? value : "—";
}

function planBadgeVariant(status) {
  if (status === "active" || status === "in_trial" || status === "non_renewing") {
    return "default";
  }
  if (status === "paused" || status === "future") return "secondary";
  if (status === "cancelled" || status === "canceled") return "destructive";
  return "outline";
}

function membershipStatus(membership) {
  if (!membership) return "—";
  if (membership.is_pending) return "Pending";
  if (membership.is_active) return "Active";
  return "Inactive";
}

function WorkspaceResultsTable({
  rows,
  selectedId,
  onSelect,
  showRole = false,
  emptyLabel = "No matching workspaces.",
}) {
  const colSpan = showRole ? 6 : 5;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Workspace</TableHead>
          {showRole ? <TableHead>User role</TableHead> : null}
          <TableHead>Owner</TableHead>
          <TableHead>Plan</TableHead>
          <TableHead className="text-right">Consumed</TableHead>
          <TableHead className="text-right">Balance</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.length === 0 ? (
          <TableRow>
            <TableCell colSpan={colSpan} className="text-sm text-gray-500">
              {emptyLabel}
            </TableCell>
          </TableRow>
        ) : (
          rows.map((row) => (
            <TableRow
              key={row.id}
              className={
                row.id === selectedId
                  ? "cursor-pointer bg-violet-50"
                  : "cursor-pointer"
              }
              onClick={() => onSelect(row.id)}
            >
              <TableCell>
                <div className="font-medium text-gray-900">{row.name}</div>
                <div className="font-mono text-xs text-gray-500">{row.id}</div>
              </TableCell>
              {showRole ? (
                <TableCell>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant="secondary">
                      {row.matched_membership?.role || "—"}
                    </Badge>
                    {row.matched_membership ? (
                      <span className="text-xs text-gray-500">
                        {membershipStatus(row.matched_membership)}
                      </span>
                    ) : null}
                  </div>
                </TableCell>
              ) : null}
              <TableCell>{dash(row.owner_email)}</TableCell>
              <TableCell>
                {row.subscription_status ? (
                  <Badge variant={planBadgeVariant(row.subscription_status)}>
                    {row.subscription_status}
                  </Badge>
                ) : (
                  "—"
                )}
              </TableCell>
              <TableCell className="text-right">
                {formatCredits(row.credits?.lifetime_debited)}
              </TableCell>
              <TableCell className="text-right">
                {formatCredits(row.credits?.balance)}
              </TableCell>
            </TableRow>
          ))
        )}
      </TableBody>
    </Table>
  );
}

function StatCard({ label, value, hint }) {
  return (
    <div className="rounded-lg border border-gray-200 bg-white p-4">
      <div className="text-xs font-medium uppercase tracking-wide text-gray-500">
        {label}
      </div>
      <div className="mt-1 text-2xl font-semibold text-gray-900">{value}</div>
      {hint ? <div className="mt-1 text-xs text-gray-500">{hint}</div> : null}
    </div>
  );
}

function CreditsTab({ summary, isLoading, onSelectWorkspace }) {
  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <p className="text-sm text-gray-600">
        Observe credit consumption across workspaces. Balances can be negative —
        this view does not grant, gate, or sell credits.
      </p>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Lifetime consumed"
          value={formatCredits(summary?.lifetime_debited)}
          hint="Sum of all debit entries"
        />
        <StatCard
          label="Lifetime credited"
          value={formatCredits(summary?.lifetime_credited)}
          hint="Manual or grant credits"
        />
        <StatCard
          label="Net balance"
          value={formatCredits(summary?.balance)}
          hint="Can be negative while observe-only"
        />
        <StatCard
          label="Workspaces with usage"
          value={summary?.workspaces_with_usage ?? 0}
          hint={`${summary?.workspaces_with_balance ?? 0} with a balance row`}
        />
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <div className="rounded-lg border border-gray-200 bg-white">
          <div className="border-b border-gray-200 px-4 py-3">
            <h2 className="text-sm font-semibold text-gray-900">
              Consumption by source
            </h2>
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Source</TableHead>
                <TableHead className="text-right">Credits</TableHead>
                <TableHead className="text-right">Entries</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(summary?.by_source || []).length === 0 ? (
                <TableRow>
                  <TableCell colSpan={3} className="text-sm text-gray-500">
                    No consumption recorded yet.
                  </TableCell>
                </TableRow>
              ) : (
                summary.by_source.map((row) => (
                  <TableRow key={row.source}>
                    <TableCell className="font-medium">{row.source}</TableCell>
                    <TableCell className="text-right">
                      {formatCredits(row.credits)}
                    </TableCell>
                    <TableCell className="text-right">{row.entries}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
        <div className="rounded-lg border border-gray-200 bg-white">
          <div className="border-b border-gray-200 px-4 py-3">
            <h2 className="text-sm font-semibold text-gray-900">Top workspaces</h2>
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Workspace</TableHead>
                <TableHead>Plan</TableHead>
                <TableHead className="text-right">Consumed</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(summary?.top_workspaces || []).length === 0 ? (
                <TableRow>
                  <TableCell colSpan={3} className="text-sm text-gray-500">
                    No workspace usage yet.
                  </TableCell>
                </TableRow>
              ) : (
                summary.top_workspaces.map((row) => (
                  <TableRow
                    key={row.id}
                    className="cursor-pointer"
                    onClick={() => onSelectWorkspace(row.id)}
                  >
                    <TableCell>
                      <div className="font-medium text-gray-900">{row.name}</div>
                      <div className="font-mono text-xs text-gray-500">{row.id}</div>
                    </TableCell>
                    <TableCell>
                      {row.subscription_status ? (
                        <Badge variant={planBadgeVariant(row.subscription_status)}>
                          {row.subscription_status}
                        </Badge>
                      ) : (
                        "—"
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      {formatCredits(row.lifetime_debited)}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </div>
    </div>
  );
}

function WorkspaceDetailSheet({
  workspaceId,
  open,
  onOpenChange,
  canDelete = false,
  onDeleted,
}) {
  const [sourceFilter, setSourceFilter] = useState("");
  const [featureFilter, setFeatureFilter] = useState("");
  const [ledgerOffset, setLedgerOffset] = useState(0);
  const [deleteOpen, setDeleteOpen] = useState(false);

  useEffect(() => {
    setLedgerOffset(0);
    setSourceFilter("");
    setFeatureFilter("");
    setDeleteOpen(false);
  }, [workspaceId]);

  useEffect(() => {
    setLedgerOffset(0);
  }, [sourceFilter, featureFilter]);

  const { data: inspect, isLoading: inspectLoading } = useSWR(
    workspaceId ? ["platform-workspace-inspect", workspaceId] : null,
    () => apiClient.getPlatformWorkspace(workspaceId),
  );

  const { data: ledger, isLoading: ledgerLoading } = useSWR(
    workspaceId
      ? [
          "platform-workspace-ledger",
          workspaceId,
          sourceFilter,
          featureFilter,
          ledgerOffset,
        ]
      : null,
    () =>
      apiClient.getPlatformWorkspaceCreditLedger(workspaceId, {
        source: sourceFilter,
        feature: featureFilter,
        limit: LEDGER_PAGE_SIZE,
        offset: ledgerOffset,
      }),
  );

  const members = inspect?.members || [];
  const ledgerRows = ledger?.results || [];
  const ledgerTotal = ledger?.total || 0;
  const sourceOptions = useMemo(
    () => Array.from(new Set(ledgerRows.map((row) => row.source).filter(Boolean))),
    [ledgerRows],
  );

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="flex h-full w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl lg:max-w-5xl"
      >
        <SheetHeader className="shrink-0 border-b border-gray-200 px-6 py-4 pr-12 text-left">
          <SheetTitle>{inspect?.workspace?.name || "Workspace"}</SheetTitle>
          <SheetDescription className="font-mono text-xs">
            {inspect?.workspace?.id || workspaceId || "—"}
          </SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto p-6">
          {inspectLoading ? (
            <div className="flex items-center justify-center py-16">
              <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
            </div>
          ) : inspect ? (
            <div className="space-y-5">
              <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                <div>
                  <dt className="text-xs text-gray-500">Slug</dt>
                  <dd className="text-sm text-gray-900">
                    {dash(inspect.workspace.slug)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-gray-500">Domain</dt>
                  <dd className="text-sm text-gray-900">
                    {dash(inspect.workspace.domain)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-gray-500">Owner</dt>
                  <dd className="text-sm text-gray-900">
                    {dash(inspect.workspace.owner_name)}
                    {inspect.workspace.owner_email
                      ? ` · ${inspect.workspace.owner_email}`
                      : ""}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-gray-500">Currency</dt>
                  <dd className="text-sm text-gray-900">
                    {dash(inspect.workspace.currency)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-gray-500">Created</dt>
                  <dd className="text-sm text-gray-900">
                    {formatDate(inspect.workspace.created_at)}
                  </dd>
                </div>
              </dl>

              <div className="grid gap-4 xl:grid-cols-2">
                <div className="rounded-lg border border-gray-200 bg-white p-4">
                  <h3 className="mb-3 text-sm font-semibold text-gray-900">Plan</h3>
                  <dl className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <dt className="text-xs text-gray-500">Status</dt>
                      <dd className="mt-1">
                        {inspect.plan.subscription_status ? (
                          <Badge
                            variant={planBadgeVariant(inspect.plan.subscription_status)}
                          >
                            {inspect.plan.subscription_status}
                          </Badge>
                        ) : (
                          "—"
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-gray-500">Price</dt>
                      <dd className="text-sm text-gray-900">
                        {dash(inspect.plan.billing_price_id)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-gray-500">Stripe customer</dt>
                      <dd className="break-all font-mono text-sm text-gray-900">
                        {dash(inspect.plan.stripe_customer_id)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-gray-500">Stripe subscription</dt>
                      <dd className="break-all font-mono text-sm text-gray-900">
                        {dash(inspect.plan.stripe_subscription_id)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-gray-500">Trial end</dt>
                      <dd className="text-sm text-gray-900">
                        {formatDate(inspect.plan.subscription_trial_end)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-gray-500">Period end</dt>
                      <dd className="text-sm text-gray-900">
                        {formatDate(inspect.plan.subscription_current_period_end)}
                      </dd>
                    </div>
                  </dl>
                </div>
                <div className="rounded-lg border border-gray-200 bg-white p-4">
                  <h3 className="mb-3 text-sm font-semibold text-gray-900">Credits</h3>
                  <div className="grid grid-cols-3 gap-3">
                    <StatCard
                      label="Consumed"
                      value={formatCredits(inspect.credits?.lifetime_debited)}
                    />
                    <StatCard
                      label="Credited"
                      value={formatCredits(inspect.credits?.lifetime_credited)}
                    />
                    <StatCard
                      label="Balance"
                      value={formatCredits(inspect.credits?.balance)}
                    />
                  </div>
                </div>
              </div>

              <div className="rounded-lg border border-gray-200 bg-white">
                <div className="border-b border-gray-200 px-4 py-3">
                  <h3 className="text-sm font-semibold text-gray-900">
                    Members ({members.length})
                  </h3>
                </div>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>User</TableHead>
                      <TableHead>Role</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Joined</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {members.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={4} className="text-sm text-gray-500">
                          No members.
                        </TableCell>
                      </TableRow>
                    ) : (
                      members.map((member) => (
                        <TableRow key={member.id}>
                          <TableCell>
                            <div className="font-medium text-gray-900">
                              {dash(member.name)}
                            </div>
                            <div className="text-xs text-gray-500">
                              {dash(member.email)}
                            </div>
                          </TableCell>
                          <TableCell>{member.role}</TableCell>
                          <TableCell>
                            {member.is_pending
                              ? "Pending"
                              : member.is_active
                                ? "Active"
                                : "Inactive"}
                          </TableCell>
                          <TableCell>{formatDate(member.joined_at)}</TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>

              <div className="rounded-lg border border-gray-200 bg-white">
                <div className="flex flex-wrap items-end justify-between gap-3 border-b border-gray-200 px-4 py-3">
                  <h3 className="text-sm font-semibold text-gray-900">
                    Ledger ({ledgerTotal})
                  </h3>
                  <div className="flex flex-wrap items-end gap-2">
                    <div>
                      <Label className="text-xs">Source</Label>
                      <select
                        className="mt-1 h-9 rounded-md border border-gray-200 bg-white px-2 text-sm"
                        value={sourceFilter}
                        onChange={(e) => setSourceFilter(e.target.value)}
                      >
                        <option value="">All sources</option>
                        {sourceOptions.map((source) => (
                          <option key={source} value={source}>
                            {source}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <Label className="text-xs">Feature</Label>
                      <Input
                        className="mt-1 h-9 w-40"
                        value={featureFilter}
                        onChange={(e) => setFeatureFilter(e.target.value)}
                        placeholder="e.g. lead_enrich"
                      />
                    </div>
                  </div>
                </div>
                {ledgerLoading ? (
                  <div className="flex items-center justify-center py-10">
                    <Loader2 className="h-5 w-5 animate-spin text-gray-400" />
                  </div>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>When</TableHead>
                        <TableHead>Source</TableHead>
                        <TableHead>Feature</TableHead>
                        <TableHead>User</TableHead>
                        <TableHead className="text-right">Raw</TableHead>
                        <TableHead className="text-right">Credits</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {ledgerRows.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={6} className="text-sm text-gray-500">
                            No ledger entries.
                          </TableCell>
                        </TableRow>
                      ) : (
                        ledgerRows.map((row) => (
                          <TableRow key={row.id}>
                            <TableCell className="whitespace-nowrap">
                              {formatDate(row.created_at)}
                            </TableCell>
                            <TableCell>{row.source}</TableCell>
                            <TableCell>{dash(row.feature)}</TableCell>
                            <TableCell>{dash(row.user_email)}</TableCell>
                            <TableCell className="text-right">
                              {formatCredits(row.raw_quantity)} {row.raw_unit}
                            </TableCell>
                            <TableCell className="text-right font-medium">
                              {row.direction === "credit" ? "+" : "−"}
                              {formatCredits(row.credits)}
                            </TableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                )}
                {ledgerTotal > LEDGER_PAGE_SIZE ? (
                  <div className="flex items-center justify-between border-t border-gray-200 px-4 py-3 text-sm text-gray-600">
                    <span>
                      {ledgerOffset + 1}–
                      {Math.min(ledgerOffset + LEDGER_PAGE_SIZE, ledgerTotal)} of{" "}
                      {ledgerTotal}
                    </span>
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={ledgerOffset === 0}
                        onClick={() =>
                          setLedgerOffset(Math.max(0, ledgerOffset - LEDGER_PAGE_SIZE))
                        }
                      >
                        Previous
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={ledgerOffset + LEDGER_PAGE_SIZE >= ledgerTotal}
                        onClick={() => setLedgerOffset(ledgerOffset + LEDGER_PAGE_SIZE)}
                      >
                        Next
                      </Button>
                    </div>
                  </div>
                ) : null}
              </div>

              {canDelete ? (
                <div className="rounded-lg border border-red-200 bg-red-50/60 p-4">
                  <h3 className="text-sm font-semibold text-red-700">Danger zone</h3>
                  <p className="mt-1 text-sm text-red-800/80">
                    Permanently delete this workspace and all of its data. Requires
                    two confirmation steps.
                  </p>
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    className="mt-3"
                    onClick={() => setDeleteOpen(true)}
                  >
                    <Trash2 className="mr-2 h-4 w-4" />
                    Delete workspace
                  </Button>
                </div>
              ) : null}
            </div>
          ) : (
            <p className="text-sm text-gray-500">Workspace not found.</p>
          )}
        </div>
        {canDelete && workspaceId ? (
          <DeleteWorkspaceDialog
            open={deleteOpen}
            onOpenChange={setDeleteOpen}
            workspaceId={workspaceId}
            workspaceName={inspect?.workspace?.name || ""}
            onDeleted={() => {
              setDeleteOpen(false);
              onDeleted?.();
            }}
          />
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

function WorkspacesPage() {
  const router = useRouter();
  const tab =
    router.query.tab === "credits" ? "credits" : "workspaces";
  const selectedId =
    typeof router.query.workspace === "string" ? router.query.workspace : "";

  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");

  useEffect(() => {
    const handle = setTimeout(() => setDebouncedQuery(query.trim()), 300);
    return () => clearTimeout(handle);
  }, [query]);

  const { data: access } = useSWR("platform-access", () =>
    apiClient.getPlatformAccess(),
  );
  const canDelete = canAccess(access?.role || "viewer", "admin");

  const { data: summary, isLoading: summaryLoading } = useSWR(
    "platform-credits-summary",
    () => apiClient.getPlatformCreditSummary({ top_limit: 10 }),
  );

  const { data: searchData, isLoading: searchLoading } = useSWR(
    ["platform-workspaces-search", debouncedQuery],
    () => apiClient.searchPlatformWorkspaces({ q: debouncedQuery, limit: 50 }),
  );

  const searchResults = searchData?.results || [];
  const matchedUsers = searchData?.users || [];
  const groupedIds = new Set(
    matchedUsers.flatMap((user) => (user.workspaces || []).map((row) => row.id)),
  );
  const ungroupedResults = searchResults.filter((row) => !groupedIds.has(row.id));

  const updateQuery = (next) => {
    const query = {};
    if (next.tab === "credits") query.tab = "credits";
    if (next.workspace) query.workspace = next.workspace;
    router.replace(
      { pathname: "/platform/workspaces", query },
      undefined,
      { shallow: true },
    );
  };

  const selectWorkspace = (workspaceId) => {
    updateQuery({ tab: "workspaces", workspace: workspaceId });
  };

  return (
    <PlatformLayout title="Workspaces/Users">
      <div className="flex h-full min-h-0 flex-col">
        <Tabs
          value={tab}
          onValueChange={(value) =>
            updateQuery({
              tab: value,
              workspace: value === "workspaces" ? selectedId : "",
            })
          }
          className="flex min-h-0 flex-1 flex-col"
        >
          <TabsList className="mb-4 w-fit shrink-0">
            <TabsTrigger value="workspaces">Workspace/User</TabsTrigger>
            <TabsTrigger value="credits">Credits</TabsTrigger>
          </TabsList>
          <TabsContent
            value="credits"
            className="mt-0 min-h-0 flex-1 overflow-y-auto pr-1"
          >
            <CreditsTab
              summary={summary}
              isLoading={summaryLoading}
              onSelectWorkspace={selectWorkspace}
            />
          </TabsContent>
          <TabsContent
            value="workspaces"
            className="mt-0 min-h-0 flex-1 overflow-y-auto pr-1"
          >
            <div className="rounded-lg border border-gray-200 bg-white p-4">
              <h2 className="mb-3 text-sm font-semibold text-gray-900">
                Find a workspace or user
              </h2>
              <Label htmlFor="workspace-search">Workspace ID, user email, or name</Label>
              <div className="relative mt-1 max-w-xl">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <Input
                  id="workspace-search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="uuid, user email, name, or workspace name"
                  className="pl-9"
                />
              </div>
              <div className="mt-4 space-y-6">
                {searchLoading ? (
                  <div className="flex items-center justify-center py-10">
                    <Loader2 className="h-5 w-5 animate-spin text-gray-400" />
                  </div>
                ) : matchedUsers.length === 0 && searchResults.length === 0 ? (
                  <p className="px-1 py-6 text-sm text-gray-500">
                    No matching workspaces or users.
                  </p>
                ) : (
                  <>
                    {matchedUsers.map((user) => (
                      <div key={user.id || user.email}>
                        <div className="mb-2">
                          <h3 className="text-sm font-semibold text-gray-900">
                            {user.name}
                          </h3>
                          <p className="text-xs text-gray-500">
                            {user.email} · {user.workspace_count} workspace
                            {user.workspace_count === 1 ? "" : "s"}
                          </p>
                        </div>
                        <WorkspaceResultsTable
                          rows={user.workspaces || []}
                          selectedId={selectedId}
                          onSelect={selectWorkspace}
                          showRole
                          emptyLabel="This user is not in any workspace."
                        />
                      </div>
                    ))}
                    {ungroupedResults.length > 0 ? (
                      <div>
                        {matchedUsers.length > 0 ? (
                          <h3 className="mb-2 text-sm font-semibold text-gray-900">
                            Other matching workspaces
                          </h3>
                        ) : null}
                        <WorkspaceResultsTable
                          rows={ungroupedResults}
                          selectedId={selectedId}
                          onSelect={selectWorkspace}
                        />
                      </div>
                    ) : null}
                  </>
                )}
              </div>
            </div>
          </TabsContent>
        </Tabs>
        <WorkspaceDetailSheet
          workspaceId={selectedId}
          open={Boolean(selectedId)}
          canDelete={canDelete}
          onOpenChange={(open) => {
            if (!open) updateQuery({ tab: "workspaces" });
          }}
          onDeleted={() => {
            updateQuery({ tab: "workspaces" });
            void globalMutate(["platform-workspaces-search", debouncedQuery]);
            void globalMutate("platform-credits-summary");
          }}
        />
      </div>
    </PlatformLayout>
  );
}

export default function PlatformWorkspacesPageWrapper() {
  return (
    <PlatformRouteGuard>
      <WorkspacesPage />
    </PlatformRouteGuard>
  );
}

PlatformWorkspacesPageWrapper.getLayout = function getLayout(page) {
  return page;
};
