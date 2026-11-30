// @ts-nocheck
import Link from "next/link";
import { Check, ExternalLink, RefreshCw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { SettingsListPagination } from "@/components/settings/settings-list-pagination";
import { PAGE_SIZE_OPTIONS } from "@/components/ui/table-list-pagination";
import { workspacePath } from "@/lib/workspacePath";
import {
  COMPANY_SIZE_OPTIONS,
  REVENUE_OPTIONS,
  labelForOption,
} from "@/lib/leadFieldOptions";
import { cn } from "@/lib/utils";
import { displayName, scoreColor } from "./utils";
import {
  LikelihoodBadge,
  PostsCell,
  RoleBadges,
  TaggedPeopleChips,
} from "./intelligence-ui";
import {
  stickyNameCellClass,
  stickyNameHeaderClass,
  stickySelectCellClass,
  stickySelectHeaderClass,
} from "./sticky-signal-table-columns";

const RESULT_TAG_META = {
  full_profile: {
    label: "Full profile",
    className: "bg-green-100 text-green-800",
  },
  email_only: { label: "Email only", className: "bg-blue-100 text-blue-800" },
  org_profile: {
    label: "Company profile",
    className: "bg-indigo-100 text-indigo-800",
  },
  no_contact_data: {
    label: "No contact data",
    className: "bg-gray-100 text-gray-700",
  },
};

function ResultTag({ tag }) {
  const meta = RESULT_TAG_META[tag] || RESULT_TAG_META.no_contact_data;
  return (
    <Badge
      className={cn("text-xs font-normal hover:bg-inherit", meta.className)}
    >
      {meta.label}
    </Badge>
  );
}

function formatEmployees(signal) {
  if (signal.enriched_employee_count) {
    return signal.enriched_employee_count.toLocaleString();
  }
  if (signal.enriched_company_size) {
    return labelForOption(
      signal.enriched_company_size,
      COMPANY_SIZE_OPTIONS,
      "—",
    );
  }
  return null;
}

function formatFirmographics(signal) {
  const parts = [];
  if (signal.enriched_industry) {
    parts.push(signal.enriched_industry);
  }
  if (signal.enriched_annual_revenue) {
    parts.push(
      labelForOption(signal.enriched_annual_revenue, REVENUE_OPTIONS, ""),
    );
  }
  if (signal.enriched_funding_stage) {
    parts.push(signal.enriched_funding_stage);
  }
  return parts.filter(Boolean).join(" · ") || null;
}

export function EnrichedReviewTable({
  signals,
  workspaceId,
  selectedIds,
  onToggleSelect,
  onToggleSelectAll,
  allSelected,
  convertingId,
  onApprove,
  onDismiss,
  pagination,
  emptyMessage,
}) {
  // Company profiles have no email/phone/role/attendance: hide those columns.
  const companyView =
    signals.length > 0 && signals.every((signal) => signal.author_kind === "company");
  const columnCount = companyView ? 10 : 15;
  const cell = "whitespace-nowrap align-middle py-3";

  return (
    <div className="space-y-3">
      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
        <Table containerClassName="border-0 rounded-none">
          <TableHeader className="bg-gray-50">
            <TableRow>
              <TableHead className={stickySelectHeaderClass()}>
                <Checkbox
                  checked={allSelected}
                  onCheckedChange={onToggleSelectAll}
                  disabled={signals.length === 0}
                  aria-label="Select all enriched signals on this page"
                />
              </TableHead>
              <TableHead
                className={cn(stickyNameHeaderClass(), "font-semibold")}
              >
                Name
              </TableHead>
              {companyView ? null : (
                <>
                  <TableHead className="min-w-[11rem] font-semibold">Email</TableHead>
                  <TableHead className="min-w-[8rem] font-semibold">Phone</TableHead>
                  <TableHead className="min-w-[9rem] font-semibold">Company</TableHead>
                </>
              )}
              <TableHead className="min-w-[6rem] font-semibold">
                Employees
              </TableHead>
              <TableHead className="min-w-[10rem] font-semibold">
                Firmographics
              </TableHead>
              <TableHead className="min-w-[7rem] font-semibold">
                Enrichment
              </TableHead>
              {companyView ? null : (
                <>
                  <TableHead className="min-w-[7rem] font-semibold">Role</TableHead>
                  <TableHead className="min-w-[7rem] font-semibold">Likelihood</TableHead>
                </>
              )}
              <TableHead className="min-w-[8rem] font-semibold">
                Tagged
              </TableHead>
              <TableHead className="w-16 font-semibold">Score</TableHead>
              <TableHead className="min-w-[7rem] font-semibold">
                Profile
              </TableHead>
              <TableHead className="min-w-[14rem] font-semibold">
                Posts
              </TableHead>
              <TableHead className="min-w-[11rem] text-right font-semibold">
                Actions
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {signals.length === 0 && emptyMessage ? (
              <TableRow>
                <TableCell
                  colSpan={columnCount}
                  className="py-12 text-center text-sm text-gray-500"
                >
                  {emptyMessage}
                </TableCell>
              </TableRow>
            ) : null}
            {signals.map((signal) => {
              const isSelected = selectedIds.has(signal.id);
              const converting = convertingId === signal.id;
              const enriching =
                signal.enrichment_status === "in_progress" ||
                signal.enrichment_status === "pending";
              const isCompany = signal.author_kind === "company";
              const canAddLead =
                signal.can_convert_to_lead !== false && !isCompany;

              return (
                <TableRow
                  key={signal.id}
                  className={cn("group", isSelected && "bg-primary/5")}
                >
                  <TableCell className={stickySelectCellClass(isSelected)}>
                    <Checkbox
                      checked={isSelected}
                      onCheckedChange={() => onToggleSelect(signal.id)}
                      disabled={!canAddLead}
                      aria-label={`Select ${displayName(signal)}`}
                    />
                  </TableCell>
                  <TableCell
                    className={cn(stickyNameCellClass(isSelected), "truncate py-3 align-middle")}
                    title={displayName(signal)}
                  >
                    {displayName(signal)}
                  </TableCell>
                  {companyView ? null : (
                    <>
                      <TableCell className={cn(cell, "text-sm")}>
                        {isCompany ? (
                          <span className="text-gray-400">—</span>
                        ) : (
                          signal.enriched_email || <span className="text-gray-400">—</span>
                        )}
                      </TableCell>
                      <TableCell className={cn(cell, "text-sm")}>
                        {isCompany ? (
                          <span className="text-gray-400">—</span>
                        ) : (
                          signal.enriched_phone || <span className="text-gray-400">—</span>
                        )}
                      </TableCell>
                      <TableCell className={cn(cell, "max-w-[10rem] truncate text-sm")}>
                        {signal.enriched_company || signal.social_headline || "—"}
                      </TableCell>
                    </>
                  )}
                  <TableCell className={cn(cell, "text-sm tabular-nums")}>
                    {formatEmployees(signal) || (
                      <span className="text-gray-400">—</span>
                    )}
                  </TableCell>
                  <TableCell
                    className={cn(cell, "max-w-[14rem] truncate text-sm")}
                    title={formatFirmographics(signal) || undefined}
                  >
                    {formatFirmographics(signal) || (
                      <span className="text-gray-400">—</span>
                    )}
                  </TableCell>
                  <TableCell className={cell}>
                    {enriching ? (
                      <Badge variant="outline" className="text-xs">
                        Enriching…
                      </Badge>
                    ) : (
                      <ResultTag tag={signal.enrichment_result_tag} />
                    )}
                  </TableCell>
                  {companyView ? null : (
                    <>
                      <TableCell className={cell}>
                        <RoleBadges roles={signal.role_labels} />
                      </TableCell>
                      <TableCell className={cell}>
                        <LikelihoodBadge likelihood={signal.attend_likelihood} />
                      </TableCell>
                    </>
                  )}
                  <TableCell className={cell}>
                    <TaggedPeopleChips people={signal.tagged_people} />
                  </TableCell>
                  <TableCell className={cell}>
                    <span
                      className={cn(
                        "inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold tabular-nums",
                        scoreColor(signal.signal_score),
                      )}
                    >
                      {signal.signal_score}
                    </span>
                  </TableCell>
                  <TableCell className={cell}>
                    {signal.social_profile_url ? (
                      <a
                        href={signal.social_profile_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                      >
                        <ExternalLink className="h-3 w-3" />
                        Profile
                      </a>
                    ) : (
                      <span className="text-gray-400">—</span>
                    )}
                  </TableCell>
                  <TableCell className="max-w-[16rem] py-3 align-middle text-xs text-gray-600">
                    <PostsCell count={signal.post_count} posts={signal.posts} compact />
                  </TableCell>
                  <TableCell className={cn(cell, "text-right")}>
                    <div className="flex items-center justify-end gap-1.5">
                      {signal.lead_slug && workspaceId ? (
                        <Link
                          href={workspacePath(
                            workspaceId,
                            `/leads/${signal.lead_slug}`,
                          )}
                          className="text-xs text-primary hover:underline self-center px-2"
                        >
                          View lead
                        </Link>
                      ) : (
                        <>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-8 px-2.5 text-gray-500 hover:text-gray-900"
                            onClick={() => onDismiss(signal.id)}
                          >
                            <X className="h-3.5 w-3.5 mr-1" />
                            Dismiss
                          </Button>
                          {canAddLead ? (
                            <Button
                              size="sm"
                              className="h-8 px-3"
                              disabled={converting || enriching}
                              onClick={() => onApprove(signal)}
                            >
                              {converting ? (
                                <>
                                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                                  Adding lead
                                </>
                              ) : (
                                <>
                                  <Check className="h-3.5 w-3.5 mr-1" />
                                  Add lead
                                </>
                              )}
                            </Button>
                          ) : null}
                        </>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      {pagination && pagination.totalCount > PAGE_SIZE_OPTIONS[0] && (
        <SettingsListPagination
          rangeStart={pagination.rangeStart}
          rangeEnd={pagination.rangeEnd}
          totalCount={pagination.totalCount}
          currentPage={pagination.currentPage}
          totalPages={pagination.totalPages}
          onPageChange={pagination.onPageChange}
          pageSize={pagination.pageSize}
          onPageSizeChange={pagination.onPageSizeChange}
          itemLabel="signal"
        />
      )}
    </div>
  );
}
