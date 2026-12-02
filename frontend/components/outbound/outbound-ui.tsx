import { useState, type KeyboardEvent, type ReactNode } from "react";
import { X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import {
  CAMPAIGN_STATUS_LABEL,
  EMPLOYEE_RANGE_OPTIONS,
  SENIORITY_OPTIONS,
  STAGE_LABEL,
  type CampaignBudget,
  type CampaignLeadStage,
  type CampaignStatus,
  type IcpDraft,
  type IcpFilters,
} from "@/lib/outbound";

const STATUS_TONE: Record<CampaignStatus, string> = {
  draft: "bg-gray-100 text-gray-700",
  active: "bg-emerald-50 text-emerald-700",
  paused: "bg-amber-50 text-amber-800",
  completed: "bg-sky-50 text-sky-700",
  stopped: "bg-red-50 text-red-700",
};

export function CampaignStatusBadge({ status }: { status: CampaignStatus }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium",
        STATUS_TONE[status] ?? STATUS_TONE.draft,
      )}
    >
      {CAMPAIGN_STATUS_LABEL[status] ?? status}
    </span>
  );
}

const STAGE_TONE: Partial<Record<CampaignLeadStage, string>> = {
  replied: "bg-emerald-50 text-emerald-700",
  enrolled: "bg-sky-50 text-sky-700",
  bounced: "bg-red-50 text-red-700",
  failed: "bg-red-50 text-red-700",
  skipped: "bg-gray-100 text-gray-500",
};

export function StageBadge({ stage }: { stage: CampaignLeadStage }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium",
        STAGE_TONE[stage] ?? "bg-gray-100 text-gray-700",
      )}
    >
      {STAGE_LABEL[stage] ?? stage}
    </span>
  );
}

export function StatTile({
  label,
  value,
  hint,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
}) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white px-4 py-3 dark:border-border dark:bg-card">
      <p className="text-xs font-medium text-gray-500">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums text-gray-900 dark:text-foreground">
        {value}
      </p>
      {hint ? <p className="mt-0.5 text-[11px] text-gray-400">{hint}</p> : null}
    </div>
  );
}

export function Panel({
  title,
  description,
  actions,
  children,
  className,
}: {
  title?: string;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "rounded-2xl border border-gray-200 bg-white p-5 dark:border-border dark:bg-card",
        className,
      )}
    >
      {title || actions ? (
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            {title ? <h2 className="text-sm font-semibold text-gray-900 dark:text-foreground">{title}</h2> : null}
            {description ? <p className="mt-0.5 text-xs text-gray-500">{description}</p> : null}
          </div>
          {actions ? <div className="shrink-0">{actions}</div> : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

/** Chip input for string lists: Enter or comma adds a value. */
export function ListInput({
  id,
  value,
  onChange,
  placeholder,
  disabled,
}: {
  id: string;
  value: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
  disabled?: boolean;
}) {
  const [draft, setDraft] = useState("");
  const add = (raw: string) => {
    const parts = raw
      .split(",")
      .map((p) => p.trim())
      .filter(Boolean)
      .filter((p) => !value.includes(p));
    if (parts.length) onChange([...value, ...parts]);
    setDraft("");
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      add(draft);
    } else if (e.key === "Backspace" && !draft && value.length) {
      onChange(value.slice(0, -1));
    }
  };
  return (
    <div
      className={cn(
        "flex min-h-9 flex-wrap items-center gap-1.5 rounded-md border border-gray-200 bg-white px-2 py-1 dark:border-border dark:bg-background",
        disabled && "opacity-60",
      )}
    >
      {value.map((v) => (
        <span
          key={v}
          className="inline-flex items-center gap-1 rounded-md bg-gray-100 px-2 py-0.5 text-xs text-gray-800 dark:bg-muted dark:text-foreground"
        >
          {v}
          {disabled ? null : (
            <button
              type="button"
              aria-label={`Remove ${v}`}
              onClick={() => onChange(value.filter((x) => x !== v))}
              className="text-gray-400 hover:text-gray-700"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </span>
      ))}
      <input
        id={id}
        value={draft}
        disabled={disabled}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={onKeyDown}
        onBlur={() => draft.trim() && add(draft)}
        placeholder={value.length ? "" : placeholder}
        className="min-w-[8rem] flex-1 bg-transparent py-1 text-sm outline-none placeholder:text-gray-400"
      />
    </div>
  );
}

function ToggleChips({
  options,
  value,
  onChange,
  disabled,
}: {
  options: { value: string; label: string }[];
  value: string[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const on = value.includes(o.value);
        return (
          <button
            key={o.value}
            type="button"
            disabled={disabled}
            aria-pressed={on}
            onClick={() =>
              onChange(on ? value.filter((v) => v !== o.value) : [...value, o.value])
            }
            className={cn(
              "rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
              on
                ? "border-primary bg-primary/10 text-primary"
                : "border-gray-200 bg-white text-gray-600 hover:bg-gray-50 dark:border-border dark:bg-background",
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

function FieldRow({ label, htmlFor, children, hint }: { label: string; htmlFor?: string; children: ReactNode; hint?: string }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={htmlFor} className="text-[13px] font-medium text-gray-800 dark:text-foreground">
        {label}
      </Label>
      {children}
      {hint ? <p className="text-[11px] text-gray-400">{hint}</p> : null}
    </div>
  );
}

/** Form for an ICP: Apollo filters, persona and exclusions. */
export function IcpEditor({
  value,
  onChange,
  disabled,
  idPrefix = "icp",
}: {
  value: IcpDraft;
  onChange: (next: IcpDraft) => void;
  disabled?: boolean;
  idPrefix?: string;
}) {
  const setFilter = (key: keyof IcpFilters, next: string[]) =>
    onChange({ ...value, filters: { ...value.filters, [key]: next } });
  const id = (k: string) => `${idPrefix}-${k}`;
  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <FieldRow label="Name" htmlFor={id("name")}>
          <Input
            id={id("name")}
            value={value.name}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, name: e.target.value })}
            placeholder="e.g. Heads of Sales at mid-size SaaS"
          />
        </FieldRow>
        <FieldRow label="Description" htmlFor={id("description")}>
          <Input
            id={id("description")}
            value={value.description}
            disabled={disabled}
            onChange={(e) => onChange({ ...value, description: e.target.value })}
            placeholder="Who this targets and why"
          />
        </FieldRow>
      </div>

      <div className="space-y-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">People</p>
        <FieldRow label="Job titles" htmlFor={id("titles")} hint="Press Enter or comma to add">
          <ListInput
            id={id("titles")}
            value={value.filters.person_titles}
            disabled={disabled}
            onChange={(v) => setFilter("person_titles", v)}
            placeholder="VP Sales, Head of Growth"
          />
        </FieldRow>
        <FieldRow label="Seniority">
          <ToggleChips
            disabled={disabled}
            options={SENIORITY_OPTIONS.map((s) => ({ value: s, label: s.replace("_", "-") }))}
            value={value.filters.person_seniorities}
            onChange={(v) => setFilter("person_seniorities", v)}
          />
        </FieldRow>
        <FieldRow label="Person locations" htmlFor={id("plocations")}>
          <ListInput
            id={id("plocations")}
            value={value.filters.person_locations}
            disabled={disabled}
            onChange={(v) => setFilter("person_locations", v)}
            placeholder="United States, London"
          />
        </FieldRow>
      </div>

      <div className="space-y-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Companies</p>
        <FieldRow label="Company size">
          <ToggleChips
            disabled={disabled}
            options={EMPLOYEE_RANGE_OPTIONS}
            value={value.filters.organization_num_employees_ranges}
            onChange={(v) => setFilter("organization_num_employees_ranges", v)}
          />
        </FieldRow>
        <div className="grid gap-4 sm:grid-cols-2">
          <FieldRow label="Industries" htmlFor={id("industries")}>
            <ListInput
              id={id("industries")}
              value={value.filters.organization_industries}
              disabled={disabled}
              onChange={(v) => setFilter("organization_industries", v)}
              placeholder="Computer Software, Fintech"
            />
          </FieldRow>
          <FieldRow label="Company locations" htmlFor={id("olocations")}>
            <ListInput
              id={id("olocations")}
              value={value.filters.organization_locations}
              disabled={disabled}
              onChange={(v) => setFilter("organization_locations", v)}
              placeholder="United States"
            />
          </FieldRow>
          <FieldRow label="Keywords" htmlFor={id("keywords")}>
            <ListInput
              id={id("keywords")}
              value={value.filters.q_organization_keyword_tags}
              disabled={disabled}
              onChange={(v) => setFilter("q_organization_keyword_tags", v)}
              placeholder="b2b, saas"
            />
          </FieldRow>
          <FieldRow label="Technologies" htmlFor={id("tech")}>
            <ListInput
              id={id("tech")}
              value={value.filters.technologies}
              disabled={disabled}
              onChange={(v) => setFilter("technologies", v)}
              placeholder="Salesforce, HubSpot"
            />
          </FieldRow>
        </div>
      </div>

      <div className="space-y-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Persona &amp; exclusions</p>
        <FieldRow label="Pains to address" htmlFor={id("pains")}>
          <ListInput
            id={id("pains")}
            value={value.persona.pains}
            disabled={disabled}
            onChange={(v) => onChange({ ...value, persona: { ...value.persona, pains: v } })}
            placeholder="Low reply rates, manual prospecting"
          />
        </FieldRow>
        <FieldRow label="Outreach angle" htmlFor={id("angle")}>
          <Input
            id={id("angle")}
            value={value.persona.angle}
            disabled={disabled}
            onChange={(e) =>
              onChange({ ...value, persona: { ...value.persona, angle: e.target.value } })
            }
            placeholder="Lead with the time saved per rep each week"
          />
        </FieldRow>
        <div className="grid gap-4 sm:grid-cols-2">
          <FieldRow label="Exclude domains" htmlFor={id("xdomains")}>
            <ListInput
              id={id("xdomains")}
              value={value.exclusions.domains}
              disabled={disabled}
              onChange={(v) => onChange({ ...value, exclusions: { ...value.exclusions, domains: v } })}
              placeholder="competitor.com"
            />
          </FieldRow>
          <FieldRow label="Exclude companies" htmlFor={id("xcompanies")}>
            <ListInput
              id={id("xcompanies")}
              value={value.exclusions.company_names}
              disabled={disabled}
              onChange={(v) =>
                onChange({ ...value, exclusions: { ...value.exclusions, company_names: v } })
              }
              placeholder="Existing customers"
            />
          </FieldRow>
        </div>
      </div>
    </div>
  );
}

function numberOrNull(raw: string): number | null {
  if (!raw.trim()) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Optional campaign limits. Blank everywhere = run until credits run out. */
export function BudgetFields({
  value,
  onChange,
  disabled,
}: {
  value: CampaignBudget;
  onChange: (next: CampaignBudget) => void;
  disabled?: boolean;
}) {
  const num = (key: keyof CampaignBudget, label: string, hint: string) => (
    <FieldRow label={label} htmlFor={`budget-${key}`} hint={hint}>
      <Input
        id={`budget-${key}`}
        type="number"
        min={1}
        inputMode="numeric"
        disabled={disabled}
        value={value[key] == null ? "" : String(value[key])}
        onChange={(e) => onChange({ ...value, [key]: numberOrNull(e.target.value) })}
        placeholder="No limit"
      />
    </FieldRow>
  );
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {num("max_total_credits", "Total credit budget", "Campaign stops when this is spent")}
      {num("max_daily_credits", "Daily credit cap", "Credits per day across all steps")}
      {num("max_leads_per_day", "New prospects per day", "Also limited by mailbox capacity")}
      <FieldRow label="End date" htmlFor="budget-end_date" hint="Optional">
        <Input
          id="budget-end_date"
          type="date"
          disabled={disabled}
          value={value.end_date ?? ""}
          onChange={(e) => onChange({ ...value, end_date: e.target.value || null })}
        />
      </FieldRow>
    </div>
  );
}

export function describeBudget(b: CampaignBudget | null | undefined): string {
  if (!b) return "Runs until credits run out";
  const parts: string[] = [];
  if (b.max_total_credits) parts.push(`${b.max_total_credits.toLocaleString()} credits total`);
  if (b.max_daily_credits) parts.push(`${b.max_daily_credits.toLocaleString()} credits/day`);
  if (b.max_leads_per_day) parts.push(`${b.max_leads_per_day} prospects/day`);
  if (b.end_date) parts.push(`until ${b.end_date}`);
  return parts.length ? parts.join(" · ") : "Runs until credits run out";
}
