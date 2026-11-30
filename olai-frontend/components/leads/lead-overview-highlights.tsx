import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/router";
import type { IconType } from "react-icons";
import {
  HiOutlineAtSymbol,
  HiOutlineBuildingOffice2,
  HiOutlineCalendarDays,
  HiOutlineChartBar,
  HiOutlineChevronDown,
  HiOutlineFire,
  HiOutlineMapPin,
  HiOutlinePhone,
  HiOutlinePencil,
} from "react-icons/hi2";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import apiClient from "@/lib/apiClient";
import EditableRecordValue from "@/components/leads/editable-record-value";
import LeadAdditionalContacts from "@/components/leads/LeadAdditionalContacts";
import { parseLeadScoreInput } from "@/lib/leadScore";
import {
  mergeLeadFieldAliases,
  normalizeLeadApiResponse,
} from "@/lib/normalizeLeadApi";
import {
  followUpFormValue,
  followUpPayload,
  formatFollowUpDate,
  type FollowUpPayload,
} from "@/lib/leadFieldOptions";
import { FollowUpDateTimeInput } from "@/components/leads/follow-up-datetime-input";
import { cn } from "@/lib/utils";
import { toast } from "react-hot-toast";

const INTEREST_LEVEL_OPTIONS = [
  { value: "cold", label: "Cold" },
  { value: "warm", label: "Warm" },
  { value: "hot", label: "Hot" },
] as const;

const INTEREST_LEVEL_LABELS: Record<string, string> = {
  cold: "Cold",
  warm: "Warm",
  hot: "Hot",
};

function icpStatusLabel(score: number | null | undefined): string {
  if (score == null) return "Not scored";
  if (score >= 70) return "Strong match";
  if (score >= 40) return "Partial match";
  return "Weak match";
}

function icpStatusClass(score: number | null | undefined): string {
  if (score == null) return "text-gray-500";
  if (score >= 70) return "text-emerald-700";
  if (score >= 40) return "text-amber-700";
  return "text-gray-600";
}

function parseLocationInput(input: string) {
  const trimmed = input.trim();
  if (!trimmed) return { city: "", state: "", country: "" };
  const parts = trimmed.split(",").map((p) => p.trim()).filter(Boolean);
  if (parts.length === 1) return { city: parts[0], state: "", country: "" };
  if (parts.length === 2) {
    return { city: parts[0], state: "", country: parts[1] };
  }
  return {
    city: parts[0],
    state: parts[1],
    country: parts.slice(2).join(", "),
  };
}

function formatLocation(lead: {
  city?: string;
  state?: string;
  country?: string;
}) {
  return [lead.city, lead.state, lead.country].filter(Boolean).join(", ");
}

function HighlightTileShell({
  label,
  icon: Icon,
  children,
  className,
}: {
  label: string;
  icon: IconType;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "rounded-xl border border-gray-200/90 bg-white px-3.5 py-3",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium text-gray-500">{label}</p>
        <Icon className="h-3.5 w-3.5 shrink-0 text-gray-400" aria-hidden />
      </div>
      <div className="mt-1.5 min-w-0">{children}</div>
    </div>
  );
}

function EditableTileValue({
  canEdit,
  isEmpty,
  emptyLabel,
  display,
  onStartEdit,
  editing,
  editor,
}: {
  canEdit: boolean;
  isEmpty: boolean;
  emptyLabel: string;
  display: ReactNode;
  onStartEdit: () => void;
  editing: boolean;
  editor: ReactNode;
}) {
  if (editing) return editor;

  return (
    <div
      className={cn(
        "group/tile flex min-w-0 items-center gap-1 rounded-md border border-transparent px-1 py-0.5 transition-colors",
        canEdit && "hover:border-gray-200 hover:bg-gray-50",
      )}
    >
      <div className="min-w-0 flex-1">
        {isEmpty ? (
          canEdit ? (
            <button
              type="button"
              onClick={onStartEdit}
              className="text-sm italic text-gray-400 hover:text-gray-600"
            >
              {emptyLabel}
            </button>
          ) : (
            <span className="text-sm italic text-gray-400">{emptyLabel}</span>
          )
        ) : (
          display
        )}
      </div>
      {canEdit ? (
        <button
          type="button"
          onClick={onStartEdit}
          className="shrink-0 rounded p-0.5 text-gray-400 opacity-0 transition-opacity hover:bg-gray-100 hover:text-gray-700 group-hover/tile:opacity-100"
          aria-label="Edit"
        >
          <HiOutlinePencil className="h-3.5 w-3.5" />
        </button>
      ) : null}
    </div>
  );
}

interface LeadOverviewHighlightsProps {
  lead: any;
  workspaceId: string;
  leadId: string;
  canEdit?: boolean;
  onLeadUpdate?: (lead: any) => void;
}

export default function LeadOverviewHighlights({
  lead,
  workspaceId,
  leadId,
  canEdit = false,
  onLeadUpdate,
}: LeadOverviewHighlightsProps) {
  const patchLead = async (payload: Record<string, unknown>) => {
    const response = await apiClient.patch(
      `/v1/${workspaceId}/leads/${leadId}/`,
      payload,
    );
    const raw = normalizeLeadApiResponse(response) ?? response;
    const updated = mergeLeadFieldAliases(
      (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>,
    );
    onLeadUpdate?.(updated);
    return updated;
  };

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <LeadScoreTile
        lead={lead}
        canEdit={canEdit}
        onSave={(score) => patchLead({ lead_score: score })}
      />
      <ComputedScoreTile
        label="ICP match"
        score={lead.icp_match_score}
        subtitle={icpStatusLabel(lead.icp_match_score)}
        icon={HiOutlineChartBar}
      />
      <ComputedScoreTile
        label="AI lead score"
        score={lead.ai_lead_score}
        icon={HiOutlineChartBar}
      />
      <InterestLevelTile
        lead={lead}
        canEdit={canEdit}
        onSave={(level) => patchLead({ event_interest_level: level || "" })}
      />
      <NextFollowUpTile
        lead={lead}
        canEdit={canEdit}
        onSave={(payload) => patchLead(payload)}
      />
      <HighlightTileShell label="Company" icon={HiOutlineBuildingOffice2}>
        <EditableRecordValue
          value={lead.company || ""}
          isEmpty={!lead.company}
          emptyLabel="Not specified"
          canEdit={canEdit}
          onSave={async (next) => {
            await patchLead({ company: next });
          }}
        />
      </HighlightTileShell>
      <HighlightTileShell label="Email" icon={HiOutlineAtSymbol}>
        <EditableRecordValue
          value={lead.email || ""}
          isEmpty={!lead.email}
          emptyLabel="Not provided"
          canEdit={canEdit}
          asLink={!!lead.email}
          href={lead.email ? `mailto:${lead.email}` : undefined}
          onSave={async (next) => {
            await patchLead({ email: next });
          }}
        />
        <LeadAdditionalContacts
          lead={lead}
          canEdit={canEdit}
          patchLead={patchLead}
          compact
          mode="emails"
        />
      </HighlightTileShell>
      <HighlightTileShell label="Phone" icon={HiOutlinePhone}>
        <EditableRecordValue
          value={lead.phone || ""}
          isEmpty={!lead.phone}
          emptyLabel="Not provided"
          canEdit={canEdit}
          asLink={!!lead.phone}
          href={
            lead.phone
              ? `tel:${String(lead.phone).trim().replace(/\s/g, "")}`
              : undefined
          }
          onSave={async (next) => {
            await patchLead({ phone: next.trim() });
          }}
        />
        <LeadAdditionalContacts
          lead={lead}
          canEdit={canEdit}
          patchLead={patchLead}
          compact
          mode="phones"
        />
      </HighlightTileShell>
      <HighlightTileShell label="Location" icon={HiOutlineMapPin}>
        <EditableRecordValue
          value={formatLocation(lead)}
          isEmpty={!formatLocation(lead)}
          emptyLabel="Not set"
          canEdit={canEdit}
          onSave={async (next) => {
            await patchLead(parseLocationInput(next));
          }}
        />
      </HighlightTileShell>
    </div>
  );
}

function LeadScoreTile({
  lead,
  canEdit,
  onSave,
}: {
  lead: any;
  canEdit: boolean;
  onSave: (score: number | null) => Promise<void>;
}) {
  const score =
    typeof lead.lead_score === "number" ? lead.lead_score : null;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(score != null ? String(score) : "");
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!editing) setDraft(score != null ? String(score) : "");
  }, [score, editing]);

  useEffect(() => {
    if (editing) inputRef.current?.focus();
  }, [editing]);

  const commit = async () => {
    const parsed = parseLeadScoreInput(draft);
    if (draft !== "" && parsed === null) {
      toast.error("Lead score must be between 0 and 100");
      return;
    }
    const unchanged =
      parsed === score ||
      (parsed == null && score == null);
    if (unchanged) {
      setEditing(false);
      return;
    }
    try {
      setSaving(true);
      await onSave(parsed);
      setEditing(false);
    } catch {
      setDraft(score != null ? String(score) : "");
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <HighlightTileShell label="Lead score" icon={HiOutlineChartBar}>
      <EditableTileValue
        canEdit={canEdit}
        isEmpty={score == null}
        emptyLabel="Not set"
        editing={editing}
        onStartEdit={() => setEditing(true)}
        display={
          <span className="text-sm font-medium text-gray-900">
            {score} / 100
          </span>
        }
        editor={
          <input
            ref={inputRef}
            type="number"
            min={0}
            max={100}
            disabled={saving}
            value={draft}
            placeholder="0–100"
            onChange={(e) => {
              const value = e.target.value;

              if (value === "") {
                setDraft("");
                return;
              }

              const num = Number(value);

              if (num >= 0 && num <= 100) {
                setDraft(value);
              } else {
                toast.error("Lead score must be between 0 and 100");
              }
            }}
            onBlur={() => void commit()}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void commit();
              }
              if (e.key === "Escape") {
                e.preventDefault();
                setDraft(score != null ? String(score) : "");
                setEditing(false);
              }
            }}
            className="w-full rounded-md border border-primary/40 bg-white px-2 py-1 text-sm text-gray-900 outline-none ring-2 ring-primary/10"
          />
        }
      />
    </HighlightTileShell>
  );
}

function ComputedScoreTile({
  label,
  score,
  subtitle,
  icon: Icon,
}: {
  label: string;
  score: number | null | undefined;
  subtitle?: string;
  icon: IconType;
}) {
  return (
    <HighlightTileShell label={label} icon={Icon}>
      {typeof score === "number" ? (
        <div className="space-y-0.5">
          <span className="text-sm font-medium text-gray-900">
            {score} / 100
          </span>
          {subtitle ? (
            <p className={cn("text-xs", icpStatusClass(score))}>{subtitle}</p>
          ) : null}
        </div>
      ) : (
        <span className="text-sm text-gray-500">Not scored</span>
      )}
    </HighlightTileShell>
  );
}

function InterestLevelTile({
  lead,
  canEdit,
  onSave,
}: {
  lead: any;
  canEdit: boolean;
  onSave: (level: string) => Promise<void>;
}) {
  const level = lead.event_interest_level || "";
  const label = level
    ? INTEREST_LEVEL_LABELS[level.toLowerCase()] || level.replace(/_/g, " ")
    : "";

  if (!canEdit) {
    return (
      <HighlightTileShell label="Interest level" icon={HiOutlineFire}>
        <span
          className={cn(
            "text-sm",
            label ? "font-medium text-gray-900" : "text-gray-400",
          )}
        >
          {label || "Not rated"}
        </span>
      </HighlightTileShell>
    );
  }

  return (
    <HighlightTileShell label="Interest level" icon={HiOutlineFire}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="group/tile flex w-full min-w-0 items-center gap-1 rounded-md border border-transparent px-1 py-0.5 text-left transition-colors hover:border-gray-200 hover:bg-gray-50"
          >
            <span
              className={cn(
                "min-w-0 flex-1 truncate text-sm",
                label ? "font-medium text-gray-900" : "italic text-gray-400",
              )}
            >
              {label || "Not rated"}
            </span>
            <HiOutlineChevronDown className="h-3.5 w-3.5 shrink-0 text-gray-400 opacity-0 transition-opacity group-hover/tile:opacity-100" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-40">
          <DropdownMenuItem onClick={() => void onSave("")}>
            <span className="text-gray-400">Not rated</span>
          </DropdownMenuItem>
          {INTEREST_LEVEL_OPTIONS.map((opt) => (
            <DropdownMenuItem
              key={opt.value}
              onClick={() => void onSave(opt.value)}
            >
              {opt.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </HighlightTileShell>
  );
}

function NextFollowUpTile({
  lead,
  canEdit,
  onSave,
}: {
  lead: any;
  canEdit: boolean;
  onSave: (payload: FollowUpPayload) => Promise<void>;
}) {
  const router = useRouter();
  const tileRef = useRef<HTMLDivElement>(null);
  const savedValue = followUpFormValue(lead.next_follow_up_date, lead.follow_up_has_time);
  const formatted = formatFollowUpDate(lead.next_follow_up_date, lead.follow_up_has_time);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(savedValue);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!editing) {
      setDraft(savedValue);
    }
  }, [savedValue, editing]);

  // Links from follow-up notifications and emails open with ?focus=follow-up.
  const focusFollowUp = router?.query?.focus === "follow-up";
  useEffect(() => {
    if (!focusFollowUp) return;
    // The wrapper is display: contents (keeps the grid); scroll the tile itself.
    tileRef.current?.firstElementChild?.scrollIntoView({ behavior: "smooth", block: "center" });
    if (canEdit) setEditing(true);
  }, [focusFollowUp, canEdit]);

  const commit = async () => {
    const next = followUpPayload(draft);
    const prevIso = lead.next_follow_up_date || null;
    const sameMoment =
      (!!next.next_follow_up_date &&
        !!prevIso &&
        new Date(next.next_follow_up_date + "Z").getTime() ===
          new Date(prevIso).getTime()) ||
      (!next.next_follow_up_date && !prevIso);
    const unchanged =
      sameMoment && next.follow_up_has_time === Boolean(lead.follow_up_has_time);
    if (unchanged) {
      setEditing(false);
      return;
    }
    try {
      setSaving(true);
      await onSave(next);
      setEditing(false);
    } catch {
      setDraft(savedValue);
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div ref={tileRef} className="contents">
    <HighlightTileShell label="Next follow-up" icon={HiOutlineCalendarDays}>
      <EditableTileValue
        canEdit={canEdit}
        isEmpty={!formatted}
        emptyLabel="Not scheduled"
        editing={editing}
        onStartEdit={() => setEditing(true)}
        display={
          <span className="text-sm font-medium text-gray-900">{formatted}</span>
        }
        editor={
          <div className="space-y-2">
            <FollowUpDateTimeInput
              disabled={saving}
              value={draft}
              onChange={setDraft}
            />
            <div className="flex gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => void commit()}
                className="rounded-md bg-primary px-2 py-1 text-xs font-medium text-white hover:bg-primary/90 disabled:opacity-50"
              >
                Save
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  setDraft(savedValue);
                  setEditing(false);
                }}
                className="rounded-md border border-gray-200 px-2 py-1 text-xs font-medium text-gray-600 hover:bg-gray-50"
              >
                Cancel
              </button>
            </div>
          </div>
        }
      />
    </HighlightTileShell>
    </div>
  );
}
