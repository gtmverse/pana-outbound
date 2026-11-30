import { useEffect, useRef, useState, type ReactNode } from "react";
import { HiOutlineChevronDown } from "react-icons/hi2";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import apiClient from "@/lib/apiClient";
import EditableRecordValue from "@/components/leads/editable-record-value";
import { OverviewSection } from "@/components/leads/lead-overview-section";
import {
  COMPANY_SIZE_OPTIONS,
  CUSTOMER_TYPE_OPTIONS,
  DEAL_BUDGET_OPTIONS,
  DECISION_ROLE_OPTIONS,
  DETAILED_NEXT_ACTION_MAX_LENGTH,
  FOLLOW_UP_REMINDER_OPTIONS,
  INTERESTED_IN_OPTIONS,
  MEETING_INTENT_OPTIONS,
  NEXT_ACTION_OPTIONS,
  PREFERRED_CONTACT_METHOD_OPTIONS,
  PURCHASE_TIMELINE_OPTIONS,
  REVENUE_OPTIONS,
  labelForOption,
  labelsForOptions,
  normalizeInterestedIn,
  toggleInterestedInValue,
} from "@/lib/leadFieldOptions";
import {
  mergeLeadFieldAliases,
  normalizeLeadApiResponse,
} from "@/lib/normalizeLeadApi";
import { cn } from "@/lib/utils";

interface LeadOverviewMoreDetailsProps {
  lead: any;
  workspaceId: string;
  leadId: string;
  canEdit?: boolean;
  onLeadUpdate?: (lead: any) => void;
}

function DetailField({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("min-w-0", className)}>
      <p className="mb-1 text-xs font-medium text-gray-500">{label}</p>
      {children}
    </div>
  );
}

function OptionSelect({
  value,
  options,
  emptyLabel,
  canEdit,
  onSelect,
}: {
  value: string | null | undefined;
  options: readonly { value: string; label: string }[];
  emptyLabel: string;
  canEdit: boolean;
  onSelect: (value: string) => void;
}) {
  const label = labelForOption(value, options, emptyLabel);
  const isEmpty = !value;

  if (!canEdit) {
    return (
      <p
        className={cn(
          "text-sm",
          isEmpty ? "text-gray-400" : "font-medium text-gray-900",
        )}
      >
        {label}
      </p>
    );
  }

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="group/opt flex w-full min-w-0 items-center gap-1 rounded-md border border-transparent px-1 py-0.5 text-left transition-colors hover:border-gray-200 hover:bg-gray-50"
        >
          <span
            className={cn(
              "min-w-0 flex-1 truncate text-sm",
              isEmpty ? "italic text-gray-400" : "font-medium text-gray-900",
            )}
          >
            {label}
          </span>
          <HiOutlineChevronDown className="h-3.5 w-3.5 shrink-0 text-gray-400 opacity-0 transition-opacity group-hover/opt:opacity-100" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-56 w-56 overflow-y-auto">
        <DropdownMenuItem
          className="cursor-pointer text-sm text-gray-400"
          onClick={() => onSelect("")}
        >
          {emptyLabel}
        </DropdownMenuItem>
        {options.map((opt) => (
          <DropdownMenuItem
            key={opt.value}
            className="cursor-pointer text-sm"
            onClick={() => onSelect(opt.value)}
          >
            {opt.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function InterestedInSelect({
  value,
  canEdit,
  onChange,
}: {
  value: string[] | string | null | undefined;
  canEdit: boolean;
  onChange: (next: string[]) => void;
}) {
  const selected = normalizeInterestedIn(value);
  const label = labelsForOptions(selected, INTERESTED_IN_OPTIONS, "Not set");
  const isEmpty = selected.length === 0;

  if (!canEdit) {
    return (
      <p
        className={cn(
          "text-sm",
          isEmpty ? "text-gray-400" : "font-medium text-gray-900",
        )}
      >
        {label}
      </p>
    );
  }

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="group/opt flex w-full min-w-0 items-center gap-1 rounded-md border border-transparent px-1 py-0.5 text-left transition-colors hover:border-gray-200 hover:bg-gray-50"
        >
          <span
            className={cn(
              "min-w-0 flex-1 truncate text-sm",
              isEmpty ? "italic text-gray-400" : "font-medium text-gray-900",
            )}
          >
            {label}
          </span>
          <HiOutlineChevronDown className="h-3.5 w-3.5 shrink-0 text-gray-400 opacity-0 transition-opacity group-hover/opt:opacity-100" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-64 w-64 overflow-y-auto">
        {INTERESTED_IN_OPTIONS.map((opt) => (
          <DropdownMenuCheckboxItem
            key={opt.value}
            checked={selected.includes(opt.value)}
            onCheckedChange={() =>
              onChange(toggleInterestedInValue(selected, opt.value))
            }
            className="cursor-pointer text-sm"
          >
            {opt.label}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function DetailTextarea({
  value,
  emptyLabel,
  canEdit,
  maxLength,
  onSave,
}: {
  value: string;
  emptyLabel: string;
  canEdit: boolean;
  maxLength: number;
  onSave: (next: string) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const [saving, setSaving] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const isEmpty = !value.trim();

  useEffect(() => {
    if (!editing) setDraft(value);
  }, [value, editing]);

  useEffect(() => {
    if (editing) textareaRef.current?.focus();
  }, [editing]);

  const commit = async () => {
    const next = draft.slice(0, maxLength).trim();
    if (next === value.trim()) {
      setEditing(false);
      return;
    }
    try {
      setSaving(true);
      await onSave(next);
      setEditing(false);
    } catch {
      setDraft(value);
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  if (!canEdit) {
    return (
      <p
        className={cn(
          "whitespace-pre-wrap text-sm",
          isEmpty ? "text-gray-400" : "font-medium text-gray-900",
        )}
      >
        {isEmpty ? emptyLabel : value}
      </p>
    );
  }

  if (editing) {
    return (
      <div className="space-y-1">
        <textarea
          ref={textareaRef}
          value={draft}
          disabled={saving}
          rows={3}
          maxLength={maxLength}
          onChange={(e) => setDraft(e.target.value.slice(0, maxLength))}
          onBlur={() => void commit()}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              setDraft(value);
              setEditing(false);
            }
          }}
          className="w-full resize-none rounded-md border border-primary/40 bg-white px-2 py-1.5 text-sm text-gray-900 outline-none ring-2 ring-primary/10"
        />
        <p className="text-right text-xs text-gray-400">
          {draft.length} / {maxLength}
        </p>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={() => setEditing(true)}
      className="group/opt w-full rounded-md border border-transparent px-1 py-0.5 text-left transition-colors hover:border-gray-200 hover:bg-gray-50"
    >
      <p
        className={cn(
          "whitespace-pre-wrap text-sm",
          isEmpty ? "italic text-gray-400" : "font-medium text-gray-900",
        )}
      >
        {isEmpty ? emptyLabel : value}
      </p>
    </button>
  );
}

function ConsentField({
  value,
  canEdit,
  onChange,
}: {
  value: boolean;
  canEdit: boolean;
  onChange: (next: boolean) => void;
}) {
  if (!canEdit) {
    return (
      <p
        className={cn(
          "text-sm",
          value ? "font-medium text-gray-900" : "text-gray-400",
        )}
      >
        {value ? "Yes" : "No"}
      </p>
    );
  }

  return (
    <label className="flex cursor-pointer items-center gap-2 rounded-md border border-transparent px-1 py-0.5 hover:border-gray-200 hover:bg-gray-50">
      <input
        type="checkbox"
        checked={value}
        onChange={(e) => onChange(e.target.checked)}
        className="h-3.5 w-3.5 rounded border-gray-300 text-primary focus:ring-gray-200"
      />
      <span className="text-sm text-gray-900">{value ? "Yes" : "No"}</span>
    </label>
  );
}

export default function LeadOverviewMoreDetails({
  lead,
  workspaceId,
  leadId,
  canEdit = false,
  onLeadUpdate,
}: LeadOverviewMoreDetailsProps) {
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
    <>
      <OverviewSection title="Company & qualification">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <DetailField label="Company size">
            <OptionSelect
              value={lead.company_size}
              options={COMPANY_SIZE_OPTIONS}
              emptyLabel="Not set"
              canEdit={canEdit}
              onSelect={(value) =>
                void patchLead({ company_size: value || null })
              }
            />
          </DetailField>

          <DetailField label="Annual revenue">
            <OptionSelect
              value={lead.annual_revenue}
              options={REVENUE_OPTIONS}
              emptyLabel="Not set"
              canEdit={canEdit}
              onSelect={(value) =>
                void patchLead({ annual_revenue: value || null })
              }
            />
          </DetailField>

          <DetailField label="Industry">
            <EditableRecordValue
              value={lead.industry || ""}
              isEmpty={!lead.industry}
              emptyLabel="Not set"
              canEdit={canEdit}
              onSave={async (next) => {
                await patchLead({ industry: next });
              }}
            />
          </DetailField>

          <DetailField label="Decision role">
            <OptionSelect
              value={
                lead.decision_role ||
                (lead.decision_maker ? "decision_maker" : "")
              }
              options={DECISION_ROLE_OPTIONS}
              emptyLabel="Not set"
              canEdit={canEdit}
              onSelect={(value) =>
                void patchLead({
                  decision_role: value || "",
                  decision_maker: value === "decision_maker",
                })
              }
            />
          </DetailField>

          <DetailField label="Interested in">
            <InterestedInSelect
              value={lead.interested_in}
              canEdit={canEdit}
              onChange={(next) => void patchLead({ interested_in: next })}
            />
          </DetailField>

          <DetailField label="Budget">
            <OptionSelect
              value={lead.deal_budget_range}
              options={DEAL_BUDGET_OPTIONS}
              emptyLabel="Not set"
              canEdit={canEdit}
              onSelect={(value) =>
                void patchLead({ deal_budget_range: value || null })
              }
            />
          </DetailField>

          <DetailField label="Timeline">
            <OptionSelect
              value={lead.purchase_timeline}
              options={PURCHASE_TIMELINE_OPTIONS}
              emptyLabel="Not set"
              canEdit={canEdit}
              onSelect={(value) =>
                void patchLead({ purchase_timeline: value || null })
              }
            />
          </DetailField>

          <p className="col-span-full border-t border-gray-100 pt-4 text-xs font-semibold uppercase tracking-wide text-gray-500">
            Additional signals
          </p>

          <DetailField label="Meeting intent">
            <OptionSelect
              value={lead.meeting_intent}
              options={MEETING_INTENT_OPTIONS}
              emptyLabel="Not set"
              canEdit={canEdit}
              onSelect={(value) =>
                void patchLead({ meeting_intent: value || null })
              }
            />
          </DetailField>

          <DetailField label="Customer type">
            <OptionSelect
              value={lead.customer_type}
              options={CUSTOMER_TYPE_OPTIONS}
              emptyLabel="Not set"
              canEdit={canEdit}
              onSelect={(value) =>
                void patchLead({ customer_type: value || null })
              }
            />
          </DetailField>

          <DetailField label="Department">
            <EditableRecordValue
              value={lead.department || ""}
              isEmpty={!lead.department}
              emptyLabel="Not set"
              canEdit={canEdit}
              onSave={async (next) => {
                await patchLead({ department: next });
              }}
            />
          </DetailField>

          <DetailField label="Tech stack">
            <EditableRecordValue
              value={lead.tech_stack || ""}
              isEmpty={!lead.tech_stack}
              emptyLabel="Not set"
              canEdit={canEdit}
              onSave={async (next) => {
                await patchLead({ tech_stack: next });
              }}
            />
          </DetailField>
        </div>
      </OverviewSection>

      <OverviewSection title="Follow-up">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <DetailField label="Next action">
            <OptionSelect
              value={lead.next_action}
              options={NEXT_ACTION_OPTIONS}
              emptyLabel="Not set"
              canEdit={canEdit}
              onSelect={(value) =>
                void patchLead({ next_action: value || "" })
              }
            />
          </DetailField>

          <DetailField label="Preferred mode of communication">
            <OptionSelect
              value={lead.preferred_contact_method}
              options={PREFERRED_CONTACT_METHOD_OPTIONS}
              emptyLabel="Not set"
              canEdit={canEdit}
              onSelect={(value) =>
                void patchLead({
                  preferred_contact_method: value || "email",
                })
              }
            />
          </DetailField>

          <DetailField label="Reminder">
            <OptionSelect
              value={lead.follow_up_reminder}
              options={FOLLOW_UP_REMINDER_OPTIONS}
              emptyLabel="Not set"
              canEdit={canEdit}
              onSelect={(value) =>
                void patchLead({ follow_up_reminder: value || "" })
              }
            />
          </DetailField>

          <DetailField label="Consent given">
            <ConsentField
              value={Boolean(lead.consent_given)}
              canEdit={canEdit}
              onChange={(next) => void patchLead({ consent_given: next })}
            />
          </DetailField>

          <DetailField label="Detailed next action" className="sm:col-span-2">
            <DetailTextarea
              value={lead.detailed_next_action || ""}
              emptyLabel="Not set"
              canEdit={canEdit}
              maxLength={DETAILED_NEXT_ACTION_MAX_LENGTH}
              onSave={async (next) => {
                await patchLead({ detailed_next_action: next });
              }}
            />
          </DetailField>
        </div>
      </OverviewSection>
    </>
  );
}
