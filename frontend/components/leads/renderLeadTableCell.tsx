import Link from "next/link";
import type { ReactNode } from "react";
import { Mail, Phone, ChevronDown, Check, Loader2, Linkedin } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { UserAvatar } from "@/components/ui/user-avatar";
import { TableCell } from "@/components/ui/table";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  leadAttributionTooltip,
  leadSourceLabel,
  leadSourcePillClass,
  isLeadAttributionColumn,
  getLeadAttributionValue,
  formatReferrerForDisplay,
  type LeadAttributionFieldKey,
} from "@/lib/leadSource";
import { useLeadSources, type LeadSourceOption } from "@/hooks/useLeadSources";
import { resolveCrmSyncProvider } from "@/lib/leadCrm";
import {
  isLeadLocationColumn,
} from "@/lib/leadLocationColumns";
import {
  statusLabel,
  statusPillClass,
  type LeadStatusRecord,
} from "@/lib/lead-statuses";
import {
  panaLifecycleLabel,
  panaLifecyclePillClass,
  resolvePanaLifecycleStage,
  PANA_LIFECYCLE_STAGES,
} from "@/lib/panaLifecycle";
import { formatCustomFieldDisplayValue } from "@/lib/formatCustomFieldDisplay";
import { LeadListProfilePreview } from "@/components/leads/LeadListProfilePreview";
import { LeadCopyableContactCell } from "@/components/leads/LeadCopyableContactCell";
import { LeadEventTableCell, type LeadEventOption } from "@/components/leads/LeadEventTableCell";
import AssigneeRecordSelect from "@/components/leads/assignee-record-select";
import TagsRecordSelect from "@/components/leads/tags-record-select";
import {
  INTEREST_LEVEL_OPTIONS,
  formatFollowUpDate,
  isFollowUpOverdue,
} from "@/lib/leadFieldOptions";
import { cn } from "@/lib/utils";
import { leadTableStickyCellClass } from "@/lib/leads-table-layout";
import {
  hasLeadEnrichMatchKeys,
  linkedinProfileHref,
  linkedinProfileLabel,
} from "@/lib/leadContactEnrich";

const LEAD_TYPE_PILL_CLASS: Record<string, string> = {
  hot: "bg-red-100 text-red-700",
  warm: "bg-amber-100 text-amber-700",
  cold: "bg-sky-100 text-sky-700",
};

export type LeadTableCellContext = {
  statusMap?: Map<string, LeadStatusRecord>;
  statuses?: LeadStatusRecord[];
  onStatusChange?: (lead: any, newStatus: string) => void | Promise<void>;
  updatingStatusLeadId?: string | null;
  onLifecycleChange?: (lead: any, newStage: string) => void | Promise<void>;
  updatingLifecycleLeadId?: string | null;
  onConsentChange?: (lead: any, given: boolean) => void | Promise<void>;
  updatingConsentLeadId?: string | null;
  onLeadTypeChange?: (lead: any, newLevel: string) => void | Promise<void>;
  updatingLeadTypeLeadId?: string | null;
  onSourceChange?: (lead: any, newSource: string) => void | Promise<void>;
  updatingSourceLeadId?: string | null;
  leadSources?: LeadSourceOption[];
  leadSourceMap?: Map<string, string>;
  /** Workspace events offered when changing a lead's event inline. */
  events?: LeadEventOption[];
  onEventChange?: (lead: any, eventId: string | null) => void | Promise<void>;
  updatingEventLeadId?: string | null;
  workspaceId?: string;
  onAssigneeChange?: (
    lead: any,
    userId: string | null,
  ) => void | Promise<void>;
  canEditAssignee?: boolean;
  onTagsChange?: (
    lead: any,
    tags: Array<{ tag_id: string; title: string; color: string }>,
  ) => void | Promise<void>;
  canEditTags?: boolean;
  showRowActions?: boolean;
  /** Tailwind right-* class for sticky status when actions column is shown. */
  statusStickyRightClass?: string;
  /** Tailwind left-* class; when set, the Name column is pinned while the rest scrolls. */
  nameStickyLeftClass?: string;
  rowSelected?: boolean;
  leadDetailHref?: (lead: any) => string;
  onEnrichLead?: (
    lead: any,
    field?: "email" | "phone" | "linkedin",
  ) => void | Promise<void>;
  enrichingLeadId?: string | null;
  enrichingField?: "email" | "phone" | "linkedin" | null;
  phonePendingLeadIds?: Set<string> | string[];
  canEnrich?: boolean;
};

function formatLeadTimestamp(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function leadAvatarName(lead: any): string {
  if (lead.first_name || lead.last_name) {
    return `${lead.first_name || ""} ${lead.last_name || ""}`.trim();
  }
  return lead.display_name || lead.email || "";
}

function getLeadEventName(lead: any): string {
  return (lead.event?.name || lead.event_name || "").trim();
}


function renderAttributionCell(lead: any, fieldKey: LeadAttributionFieldKey) {
  const value = getLeadAttributionValue(lead, fieldKey);
  const cellClass =
    "whitespace-nowrap text-gray-700 text-xs max-w-[12rem] truncate";

  if (fieldKey === "referrer") {
    const { short, full } = formatReferrerForDisplay(value);
    if (!full) {
      return (
        <TableCell key={fieldKey} className={cellClass}>
          —
        </TableCell>
      );
    }
    if (short === full) {
      return (
        <TableCell key={fieldKey} className={cellClass} title={full}>
          {short}
        </TableCell>
      );
    }
    return (
      <TableCell key={fieldKey} className={cellClass}>
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="cursor-default underline decoration-dotted decoration-gray-300 underline-offset-2">
              {short}
            </span>
          </TooltipTrigger>
          <TooltipContent side="top" className="max-w-sm break-all text-xs">
            {full}
          </TooltipContent>
        </Tooltip>
      </TableCell>
    );
  }

  if (!value) {
    return (
      <TableCell key={fieldKey} className={cellClass}>
        —
      </TableCell>
    );
  }

  return (
    <TableCell key={fieldKey} className={cellClass} title={value}>
      {value}
    </TableCell>
  );
}

function LeadStatusTableCell({
  lead,
  colId,
  statusMap,
  statuses,
  onStatusChange,
  updatingStatusLeadId,
  showRowActions = false,
  statusStickyRightClass = "right-10",
  rowSelected = false,
}: {
  lead: any;
  colId: string;
  statusMap: Map<string, LeadStatusRecord>;
  statuses: LeadStatusRecord[];
  onStatusChange?: (lead: any, newStatus: string) => void | Promise<void>;
  updatingStatusLeadId?: string | null;
  showRowActions?: boolean;
  statusStickyRightClass?: string;
  rowSelected?: boolean;
}) {
  const leadId = String(lead.id);
  const isUpdating = updatingStatusLeadId === leadId;
  const pill = statusPillClass(lead.status, statusMap);
  const currentSlug = lead.status || statuses[0]?.slug || "new";

  return (
    <TableCell
      key={colId}
      className={cn(
        "min-w-[8.5rem] px-2 py-3",
        leadTableStickyCellClass(
          rowSelected,
          "status",
          showRowActions,
          statusStickyRightClass,
        ),
      )}
      onClick={(e) => e.stopPropagation()}
    >
      <DropdownMenu>
        <DropdownMenuTrigger asChild disabled={isUpdating || !onStatusChange}>
          <button
            type="button"
            className={cn(
              pill.className,
              "gap-1 cursor-pointer hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
              isUpdating && "opacity-60 cursor-wait",
            )}
            style={pill.style}
            aria-label={`Change status for ${lead.display_name || lead.email || "lead"}`}
          >
            {isUpdating ? (
              <Loader2 className="h-3 w-3 animate-spin shrink-0" />
            ) : null}
            {statusLabel(lead.status, statusMap)}
            <ChevronDown className="h-3 w-3 shrink-0 opacity-70" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-52 max-h-64 overflow-y-auto">
          {statuses.map((status) => {
            const isSelected = currentSlug === status.slug;
            const itemPill = statusPillClass(status.slug, statusMap);
            return (
              <DropdownMenuItem
                key={status.id}
                className={cn(
                  "flex cursor-pointer items-center gap-2",
                  isSelected && "bg-gray-50",
                )}
                onClick={() => {
                  if (!isSelected && onStatusChange) {
                    void onStatusChange(lead, status.slug);
                  }
                }}
              >
                <span
                  className={cn(itemPill.className, "px-2 py-0.5 text-[11px]")}
                  style={itemPill.style}
                >
                  {status.name}
                </span>
                {isSelected ? (
                  <Check className="ml-auto h-4 w-4 shrink-0 text-primary" />
                ) : null}
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    </TableCell>
  );
}

function leadTypeOption(value: string | null | undefined) {
  const raw = String(value || "").trim().toLowerCase();
  return INTEREST_LEVEL_OPTIONS.find((item) => item.value === raw) ?? null;
}

function leadTypePillClass(value: string) {
  return cn(
    "inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium",
    LEAD_TYPE_PILL_CLASS[value] || "bg-gray-100 text-gray-600",
  );
}

function LeadTypeTableCell({
  lead,
  colId,
  onLeadTypeChange,
  updatingLeadTypeLeadId,
}: {
  lead: any;
  colId: string;
  onLeadTypeChange?: (lead: any, newLevel: string) => void | Promise<void>;
  updatingLeadTypeLeadId?: string | null;
}) {
  const leadId = String(lead.id);
  const isUpdating = updatingLeadTypeLeadId === leadId;
  const option = leadTypeOption(lead.event_interest_level);
  const current = option?.value || "";
  const canEdit = Boolean(onLeadTypeChange);

  const badge = option ? (
    <span className={leadTypePillClass(option.value)}>
      <span aria-hidden>{option.emoji}</span>
      {option.label}
    </span>
  ) : (
    <span className="text-gray-400">—</span>
  );

  if (!canEdit) {
    return (
      <TableCell key={colId} className="whitespace-nowrap px-2 text-gray-700">
        {badge}
      </TableCell>
    );
  }

  return (
    <TableCell
      key={colId}
      className="min-w-[8.5rem] whitespace-nowrap px-2 py-3"
      onClick={(e) => e.stopPropagation()}
    >
      <DropdownMenu>
        <DropdownMenuTrigger asChild disabled={isUpdating}>
          <button
            type="button"
            className={cn(
              "inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium cursor-pointer hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
              option
                ? LEAD_TYPE_PILL_CLASS[option.value] || "bg-gray-100 text-gray-700"
                : "bg-gray-50 text-gray-500",
              isUpdating && "opacity-60 cursor-wait",
            )}
            aria-label={`Change lead type for ${lead.display_name || lead.email || "lead"}`}
          >
            {isUpdating ? (
              <Loader2 className="h-3 w-3 animate-spin shrink-0" />
            ) : option ? (
              <span aria-hidden>{option.emoji}</span>
            ) : null}
            {option ? option.label : "Not rated"}
            <ChevronDown className="h-3 w-3 shrink-0 opacity-70" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-44">
          <DropdownMenuItem
            className={cn(
              "flex cursor-pointer items-center gap-2",
              !current && "bg-gray-50",
            )}
            onClick={() => {
              if (current && onLeadTypeChange) {
                void onLeadTypeChange(lead, "");
              }
            }}
          >
            <span className="text-xs text-gray-400">Not rated</span>
            {!current ? (
              <Check className="ml-auto h-4 w-4 shrink-0 text-primary" />
            ) : null}
          </DropdownMenuItem>
          {INTEREST_LEVEL_OPTIONS.map((item) => {
            const isSelected = current === item.value;
            return (
              <DropdownMenuItem
                key={item.value}
                className={cn(
                  "flex cursor-pointer items-center gap-2",
                  isSelected && "bg-gray-50",
                )}
                onClick={() => {
                  if (!isSelected && onLeadTypeChange) {
                    void onLeadTypeChange(lead, item.value);
                  }
                }}
              >
                <span className={cn(leadTypePillClass(item.value), "px-2 py-0.5")}>
                  <span aria-hidden>{item.emoji}</span>
                  {item.label}
                </span>
                {isSelected ? (
                  <Check className="ml-auto h-4 w-4 shrink-0 text-primary" />
                ) : null}
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    </TableCell>
  );
}

function LeadLifecycleTableCell({
  lead,
  colId,
  onLifecycleChange,
  updatingLifecycleLeadId,
}: {
  lead: any;
  colId: string;
  onLifecycleChange?: (lead: any, newStage: string) => void | Promise<void>;
  updatingLifecycleLeadId?: string | null;
}) {
  const leadId = String(lead.id);
  const isUpdating = updatingLifecycleLeadId === leadId;
  const current = resolvePanaLifecycleStage(lead);
  const canEdit = Boolean(onLifecycleChange);

  if (!canEdit) {
    return (
      <TableCell key={colId} className="min-w-[8.5rem] px-2 py-3">
        <span className={panaLifecyclePillClass(current)}>
          {panaLifecycleLabel(current)}
        </span>
      </TableCell>
    );
  }

  return (
    <TableCell
      key={colId}
      className="min-w-[8.5rem] px-2 py-3"
      onClick={(e) => e.stopPropagation()}
    >
      <DropdownMenu>
        <DropdownMenuTrigger asChild disabled={isUpdating}>
          <button
            type="button"
            className={cn(
              panaLifecyclePillClass(current),
              "gap-1 cursor-pointer hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
              isUpdating && "opacity-60 cursor-wait",
            )}
            aria-label={`Change lifecycle for ${lead.display_name || lead.email || "lead"}`}
          >
            {isUpdating ? (
              <Loader2 className="h-3 w-3 animate-spin shrink-0" />
            ) : null}
            {panaLifecycleLabel(current)}
            <ChevronDown className="h-3 w-3 shrink-0 opacity-70" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          className="w-52 max-h-64 overflow-y-auto"
        >
          {PANA_LIFECYCLE_STAGES.map((stage) => {
            const isSelected = current === stage.value;
            return (
              <DropdownMenuItem
                key={stage.value}
                className={cn(
                  "flex cursor-pointer items-center gap-2",
                  isSelected && "bg-gray-50",
                )}
                onClick={() => {
                  if (!isSelected && onLifecycleChange) {
                    void onLifecycleChange(lead, stage.value);
                  }
                }}
              >
                <span
                  className={cn(
                    panaLifecyclePillClass(stage.value),
                    "px-2 py-0.5 text-[11px]",
                  )}
                >
                  {stage.label}
                </span>
                {isSelected ? (
                  <Check className="ml-auto h-4 w-4 shrink-0 text-primary" />
                ) : null}
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    </TableCell>
  );
}

const CONSENT_OPTIONS = [true, false];

function LeadConsentTableCell({
  lead,
  colId,
  onConsentChange,
  updatingConsentLeadId,
}: {
  lead: any;
  colId: string;
  onConsentChange?: (lead: any, given: boolean) => void | Promise<void>;
  updatingConsentLeadId?: string | null;
}) {
  const given = Boolean(lead.consent_given);
  const label = given ? "Yes" : "No";
  const isUpdating = updatingConsentLeadId === String(lead.id);

  if (!onConsentChange) {
    return (
      <TableCell key={colId} className="whitespace-nowrap text-gray-700">
        {label}
      </TableCell>
    );
  }

  return (
    <TableCell
      key={colId}
      className="whitespace-nowrap text-gray-700"
      onClick={(e) => e.stopPropagation()}
    >
      <DropdownMenu>
        <DropdownMenuTrigger asChild disabled={isUpdating}>
          <button
            type="button"
            className={cn(
              "inline-flex items-center gap-1 rounded-md px-1 py-0.5 -ml-1 hover:bg-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
              isUpdating && "opacity-60 cursor-wait",
            )}
            aria-label={`Marketing consent for ${lead.display_name || lead.email || "lead"}: ${label}. Change`}
          >
            {label}
            {isUpdating ? (
              <Loader2 className="h-3 w-3 shrink-0 animate-spin text-gray-400" />
            ) : null}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-36">
          {CONSENT_OPTIONS.map((option) => {
            const isSelected = given === option;
            return (
              <DropdownMenuItem
                key={String(option)}
                className={cn(
                  "flex cursor-pointer items-center gap-2",
                  isSelected && "bg-gray-50",
                )}
                onClick={() => {
                  if (!isSelected) void onConsentChange(lead, option);
                }}
              >
                {option ? "Yes" : "No"}
                {isSelected ? (
                  <Check className="ml-auto h-4 w-4 shrink-0 text-primary" />
                ) : null}
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    </TableCell>
  );
}

function LeadSourceTableCell({
  lead,
  colId,
  onSourceChange,
  updatingSourceLeadId,
  leadSources: contextSources,
  leadSourceMap: contextSourceMap,
}: {
  lead: any;
  colId: string;
  onSourceChange?: (lead: any, newSource: string) => void | Promise<void>;
  updatingSourceLeadId?: string | null;
  leadSources?: LeadSourceOption[];
  leadSourceMap?: Map<string, string>;
}) {
  const { sources: hookSources, sourceMap: hookSourceMap, isLoading } = useLeadSources();
  const sources = contextSources && contextSources.length > 0 ? contextSources : hookSources;
  const sourceMap = contextSourceMap && contextSourceMap.size > 0 ? contextSourceMap : hookSourceMap;

  const leadId = String(lead.id);
  const isUpdating = updatingSourceLeadId === leadId;
  const canEdit = Boolean(onSourceChange);

  const attributionTip = leadAttributionTooltip(lead.raw_payload);
  const crmSyncProvider = resolveCrmSyncProvider(lead);
  const currentSource = (lead.source || "").trim();
  const currentLabel =
    sourceMap.get(currentSource) ||
    leadSourceLabel(lead.source, lead.raw_payload, lead.event_channel, sourceMap);

  const pillClass = leadSourcePillClass(lead.source, crmSyncProvider);

  const badgeContent = (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium",
        pillClass,
      )}
    >
      {currentLabel}
    </span>
  );

  if (!canEdit) {
    return (
      <TableCell key={colId} className="whitespace-nowrap px-2 text-gray-700">
        {attributionTip ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="inline-flex">{badgeContent}</span>
            </TooltipTrigger>
            <TooltipContent
              side="top"
              className="max-w-xs whitespace-pre-line text-xs"
            >
              {attributionTip}
            </TooltipContent>
          </Tooltip>
        ) : (
          badgeContent
        )}
      </TableCell>
    );
  }

  return (
    <TableCell
      key={colId}
      className="min-w-[8.5rem] whitespace-nowrap px-2 py-3"
      onClick={(e) => e.stopPropagation()}
    >
      <DropdownMenu>
        <DropdownMenuTrigger asChild disabled={isUpdating}>
          <button
            type="button"
            className={cn(
              "inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium cursor-pointer hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 transition-colors",
              pillClass,
              isUpdating && "opacity-60 cursor-wait",
            )}
            title={attributionTip || undefined}
            aria-label={`Change source for ${lead.display_name || lead.email || "lead"}`}
          >
            {isUpdating ? (
              <Loader2 className="h-3 w-3 animate-spin shrink-0" />
            ) : null}
            <span>{currentLabel}</span>
            <ChevronDown className="h-3 w-3 shrink-0 opacity-70" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          className="w-56 max-h-64 overflow-y-auto"
        >
          {isLoading && (!sources || sources.length === 0) ? (
            <div className="flex items-center gap-2 px-2 py-3 text-xs text-gray-500">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Loading sources…
            </div>
          ) : (
            sources.map((item) => {
              const isSelected =
                currentSource.toLowerCase() === item.value.toLowerCase();
              const itemPill = leadSourcePillClass(item.value);
              return (
                <DropdownMenuItem
                  key={item.value}
                  className={cn(
                    "flex cursor-pointer items-center justify-between gap-2 text-xs",
                    isSelected && "bg-gray-50 font-medium text-primary",
                  )}
                  onClick={() => {
                    if (!isSelected && onSourceChange) {
                      void onSourceChange(lead, item.value);
                    }
                  }}
                >
                  <span
                    className={cn(
                      "rounded px-1.5 py-0.5 text-[11px] font-medium",
                      itemPill,
                    )}
                  >
                    {item.label}
                  </span>
                  {isSelected ? (
                    <Check className="ml-auto h-4 w-4 shrink-0 text-primary" />
                  ) : null}
                </DropdownMenuItem>
              );
            })
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </TableCell>
  );
}

function renderLeadUserCell(
  colId: string,
  user: {
    name?: string;
    email?: string;
    avatar_url?: string;
    avatar?: string;
  } | null | undefined,
) {
  const displayName = user?.name || user?.email || "";
  if (!displayName) {
    return (
      <TableCell
        key={colId}
        className="whitespace-nowrap text-gray-400 max-w-[12rem]"
      >
        —
      </TableCell>
    );
  }
  return (
    <TableCell key={colId} className="whitespace-nowrap text-gray-700">
      <span className="inline-flex min-w-0 max-w-[12rem] items-center gap-2">
        <UserAvatar
          name={displayName}
          email={user?.email}
          toneSeed={user?.email || displayName}
          src={user?.avatar_url || user?.avatar}
          size="sm"
          className="shrink-0"
        />
        <span className="truncate">{displayName}</span>
      </span>
    </TableCell>
  );
}

function resolveContext(
  contextOrMap?: LeadTableCellContext | Map<string, LeadStatusRecord>,
): LeadTableCellContext {
  if (contextOrMap instanceof Map) {
    return { statusMap: contextOrMap };
  }
  return contextOrMap ?? {};
}

export function renderLeadTableCell(
  lead: any,
  col: any,
  contextOrMap?: LeadTableCellContext | Map<string, LeadStatusRecord>,
) {
  const {
    statusMap = new Map(),
    statuses = [],
    onStatusChange,
    updatingStatusLeadId,
    onLifecycleChange,
    updatingLifecycleLeadId,
    onConsentChange,
    updatingConsentLeadId,
    onLeadTypeChange,
    updatingLeadTypeLeadId,
    onSourceChange,
    updatingSourceLeadId,
    leadSources,
    leadSourceMap,
    events,
    onEventChange,
    updatingEventLeadId,
    workspaceId,
    onAssigneeChange,
    canEditAssignee = false,
    onTagsChange,
    canEditTags = false,
    showRowActions = false,
    statusStickyRightClass = "right-10",
    nameStickyLeftClass,
    rowSelected = false,
    leadDetailHref,
    onEnrichLead,
    enrichingLeadId,
    enrichingField,
    phonePendingLeadIds,
    canEnrich = false,
  } = resolveContext(contextOrMap);

  const leadId = String(lead.id);
  const showEnrich = Boolean(canEnrich && onEnrichLead);
  const enrichDisabled = !hasLeadEnrichMatchKeys(lead);
  const phonePending =
    showEnrich &&
    (phonePendingLeadIds instanceof Set
      ? phonePendingLeadIds.has(leadId)
      : Array.isArray(phonePendingLeadIds) &&
        phonePendingLeadIds.includes(leadId));

  switch (col.id) {
    case "name": {
      const href = leadDetailHref?.(lead);
      const nameContent = (
        <div className="flex items-center gap-2 min-w-0">
          <UserAvatar
            name={leadAvatarName(lead)}
            email={lead.email}
            src={lead.avatar_url}
            size="md"
            className="shrink-0"
          />
          <span className="truncate">
            {lead.display_name || lead.first_name || "—"}
          </span>
        </div>
      );
      return (
        <TableCell
          key={col.id}
          className={cn(
            "whitespace-nowrap font-medium text-gray-900",
            nameStickyLeftClass &&
              cn(
                "min-w-[12rem] max-w-[18rem]",
                leadTableStickyCellClass(
                  rowSelected,
                  "name",
                  showRowActions,
                  statusStickyRightClass,
                  nameStickyLeftClass,
                ),
              ),
          )}
        >
          <LeadListProfilePreview lead={lead} statusMap={statusMap}>
            {href ? (
              <Link
                href={href}
                className="block min-w-0 text-gray-900 hover:underline"
                onClick={(e) => e.stopPropagation()}
              >
                {nameContent}
              </Link>
            ) : (
              nameContent
            )}
          </LeadListProfilePreview>
        </TableCell>
      );
    }
    case "company":
      return (
        <TableCell key={col.id} className="whitespace-nowrap text-gray-700">
          {lead.company || "-"}
        </TableCell>
      );
    case "job_title":
      return (
        <TableCell key={col.id} className="whitespace-nowrap text-gray-700">
          {lead.job_title || "-"}
        </TableCell>
      );
    case "email":
      return (
        <LeadCopyableContactCell
          key={col.id}
          colId={col.id}
          value={lead.email}
          icon={Mail}
          copyLabel="Email"
          emptyDisplay="-"
          canEnrich={showEnrich}
          onEnrich={showEnrich ? () => onEnrichLead?.(lead, "email") : undefined}
          enriching={enrichingLeadId === leadId && enrichingField === "email"}
          enrichDisabled={enrichDisabled}
        />
      );
    case "phone":
      return (
        <LeadCopyableContactCell
          key={col.id}
          colId={col.id}
          value={lead.phone}
          icon={Phone}
          copyLabel="Phone"
          emptyDisplay="-"
          canEnrich={showEnrich}
          onEnrich={showEnrich ? () => onEnrichLead?.(lead, "phone") : undefined}
          enriching={enrichingLeadId === leadId && enrichingField === "phone"}
          enrichDisabled={enrichDisabled}
          enrichPending={phonePending}
        />
      );
    case "linkedin_url":
      return (
        <LeadCopyableContactCell
          key={col.id}
          colId={col.id}
          value={lead.linkedin_url}
          href={linkedinProfileHref(lead.linkedin_url)}
          displayValue={linkedinProfileLabel(lead.linkedin_url)}
          icon={Linkedin}
          copyLabel="LinkedIn"
          emptyDisplay="-"
          canEnrich={showEnrich}
          onEnrich={showEnrich ? () => onEnrichLead?.(lead, "linkedin") : undefined}
          enriching={enrichingLeadId === leadId && enrichingField === "linkedin"}
          enrichDisabled={enrichDisabled}
        />
      );
    case "tags":
      return (
        <TableCell
          key={col.id}
          className="min-w-[12rem] max-w-[18rem] align-middle"
          onClick={(e) => e.stopPropagation()}
        >
          {workspaceId ? (
            <TagsRecordSelect
              workspaceId={workspaceId}
              tags={lead.tags || []}
              canEdit={Boolean(canEditTags && onTagsChange)}
              onSave={async (nextTags) => {
                await onTagsChange?.(lead, nextTags);
              }}
            />
          ) : (
            <span className="text-gray-400">—</span>
          )}
        </TableCell>
      );
    case "pana_lifecycle_stage":
      return (
        <LeadLifecycleTableCell
          key={col.id}
          lead={lead}
          colId={col.id}
          onLifecycleChange={onLifecycleChange}
          updatingLifecycleLeadId={updatingLifecycleLeadId}
        />
      );
    case "consent_given":
      return (
        <LeadConsentTableCell
          key={col.id}
          lead={lead}
          colId={col.id}
          onConsentChange={onConsentChange}
          updatingConsentLeadId={updatingConsentLeadId}
        />
      );
    case "status":
      return (
        <LeadStatusTableCell
          key={col.id}
          lead={lead}
          colId={col.id}
          statusMap={statusMap}
          statuses={statuses}
          onStatusChange={onStatusChange}
          updatingStatusLeadId={updatingStatusLeadId}
          showRowActions={showRowActions}
          statusStickyRightClass={statusStickyRightClass}
          rowSelected={rowSelected}
        />
      );
    case "event_interest_level":
      return (
        <LeadTypeTableCell
          key={col.id}
          lead={lead}
          colId={col.id}
          onLeadTypeChange={onLeadTypeChange}
          updatingLeadTypeLeadId={updatingLeadTypeLeadId}
        />
      );
    case "source":
      return (
        <LeadSourceTableCell
          key={col.id}
          lead={lead}
          colId={col.id}
          onSourceChange={onSourceChange}
          updatingSourceLeadId={updatingSourceLeadId}
          leadSources={leadSources}
          leadSourceMap={leadSourceMap}
        />
      );
    case "assigned_to": {
      const assignedName =
        lead.assigned_to?.name || lead.assigned_to?.email || "";
      return (
        <TableCell
          key={col.id}
          className="whitespace-nowrap text-gray-700 min-w-[10rem] max-w-[14rem]"
          onClick={(e) => e.stopPropagation()}
        >
          {workspaceId && canEditAssignee && onAssigneeChange ? (
            <AssigneeRecordSelect
              workspaceId={workspaceId}
              assignedTo={lead.assigned_to}
              canEdit
              onSave={async (userId) => {
                await onAssigneeChange(lead, userId);
              }}
            />
          ) : assignedName ? (
            <span className="inline-flex min-w-0 max-w-[12rem] items-center gap-2">
              <UserAvatar
                name={assignedName}
                email={lead.assigned_to?.email}
                toneSeed={lead.assigned_to?.email || assignedName}
                src={
                  lead.assigned_to?.avatar_url || lead.assigned_to?.avatar
                }
                size="sm"
                className="shrink-0"
              />
              <span className="truncate">{assignedName}</span>
            </span>
          ) : (
            <span className="text-gray-400">—</span>
          )}
        </TableCell>
      );
    }
    case "captured_by":
      return renderLeadUserCell(col.id, lead.captured_by);
    case "lead_score":
      return (
        <TableCell
          key={col.id}
          className="pr-3 text-right font-semibold text-gray-900 tabular-nums"
        >
          {typeof lead.lead_score === "number" ? lead.lead_score : "—"}
        </TableCell>
      );
    case "event_name":
      return (
        <LeadEventTableCell
          key={col.id}
          lead={lead}
          colId={col.id}
          eventName={getLeadEventName(lead)}
          events={events}
          onEventChange={onEventChange}
          updatingEventLeadId={updatingEventLeadId}
        />
      );
    case "activations_attended": {
      const rows = Array.isArray(lead.activations_attended)
        ? lead.activations_attended
        : [];
      if (!rows.length) {
        return (
          <TableCell key={col.id} className="max-w-[14rem] align-middle">
            <span className="text-gray-400">—</span>
          </TableCell>
        );
      }
      const title = rows.map((r: any) => r.name).filter(Boolean).join(", ");
      return (
        <TableCell
          key={col.id}
          className="max-w-[16rem] align-middle"
          title={title}
        >
          <div className="flex max-w-full flex-wrap gap-1">
            {rows.slice(0, 3).map((row: any) => (
              <span
                key={row.id}
                className="inline-flex max-w-[9rem] items-center gap-1 truncate rounded-md border border-gray-100 bg-gray-50 px-1.5 py-0.5 text-[11px] font-medium text-gray-700"
              >
                <span
                  className="h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: row.color || "#6B7280" }}
                  aria-hidden
                />
                <span className="truncate">{row.name}</span>
              </span>
            ))}
            {rows.length > 3 ? (
              <span className="text-[11px] text-gray-500">
                +{rows.length - 3}
              </span>
            ) : null}
          </div>
        </TableCell>
      );
    }
    case "captured_at":
    case "created_at":
    case "updated_at":
      return (
        <TableCell
          key={col.id}
          className="whitespace-nowrap text-gray-700 text-xs tabular-nums"
        >
          {formatLeadTimestamp(lead[col.id])}
        </TableCell>
      );
    case "next_follow_up_date": {
      const value = lead.next_follow_up_date;
      const formatted = formatFollowUpDate(value, lead.follow_up_has_time) || "—";
      const overdue = isFollowUpOverdue(value);
      return (
        <TableCell
          key={col.id}
          className={cn(
            "whitespace-nowrap text-xs tabular-nums",
            overdue ? "font-medium text-red-600" : "text-gray-700",
          )}
        >
          {formatted}
        </TableCell>
      );
    }
    default:
      if (isLeadAttributionColumn(col.id)) {
        return renderAttributionCell(lead, col.id);
      }
      if (isLeadLocationColumn(col.id)) {
        const value =
          col.id === "capture_ip"
            ? (lead.capture_ip || "").trim()
            : col.id === "ip_country" ||
                col.id === "ip_state" ||
                col.id === "ip_city"
              ? (lead[col.id] || "").trim()
              : (lead[col.id] || "").trim();
        const cellClass =
          "whitespace-nowrap text-gray-700 text-xs max-w-[12rem] truncate";
        return (
          <TableCell key={col.id} className={cellClass} title={value || undefined}>
            {value || "—"}
          </TableCell>
        );
      }
      if (col.customFieldName) {
        const raw = lead.custom_fields_data?.[col.customFieldName];
        const fieldDef = {
          name: col.customFieldName,
          label: col.label,
          type: col.customFieldType || "short_text",
          options: col.customFieldOptions,
        };
        const display = formatCustomFieldDisplayValue(fieldDef, raw);
        return (
          <TableCell
            key={col.id}
            className="whitespace-nowrap text-gray-700 text-xs max-w-[14rem] truncate"
            title={
              typeof display === "string" && display !== "Not set"
                ? display
                : undefined
            }
          >
            {display === "Not set" ? "—" : display}
          </TableCell>
        );
      }
      return null;
  }
}
