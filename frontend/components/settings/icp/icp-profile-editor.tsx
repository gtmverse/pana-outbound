import type { ReactNode } from "react";
import Link from "next/link";
import { Sparkles } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { workspacePath } from "@/lib/workspacePath";
import {
  ICP_RANGE_PRESETS,
  icpLocations,
  icpSizeLabel,
  type IcpProfileDraft,
  type IcpRangeBand,
} from "@/lib/icpProfiles";
import { ICP_FIELD_OPTION_TYPES, useIcpRangeBands } from "@/lib/icpOptions";
import { IcpOptionsInput } from "./icp-options-input";
import { CompetitorsManager, useCompetitors } from "./competitors-manager";

export const ICP_TABS = [
  "Overview",
  "Company fit",
  "People",
  "Competitors",
  "Priorities",
  "Exclusions",
] as const;
export type IcpTab = (typeof ICP_TABS)[number];

type ListKey = {
  [K in keyof IcpProfileDraft]-?: IcpProfileDraft[K] extends string[] ? K : never;
}[keyof IcpProfileDraft];

interface EditorProps {
  draft: IcpProfileDraft;
  onChange: (patch: Partial<IcpProfileDraft>) => void;
  tab: IcpTab;
  canEdit: boolean;
  workspaceId: string;
}

function Field({
  label,
  htmlFor,
  hint,
  className,
  children,
}: {
  label: string;
  htmlFor?: string;
  hint?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label htmlFor={htmlFor} className="text-[13px] font-medium text-gray-800">
        {label}
      </Label>
      {children}
      {hint ? <p className="text-xs text-gray-500">{hint}</p> : null}
    </div>
  );
}

function SectionIntro({ step, title, children }: { step: string; title: string; children: ReactNode }) {
  return (
    <div className="mb-5">
      <h3 className="text-base font-semibold text-gray-900">
        {step} · {title}
      </h3>
      <p className="mt-1 text-sm text-gray-600">{children}</p>
    </div>
  );
}

function Callout({ children }: { children: ReactNode }) {
  return (
    <div className="mt-5 rounded-lg bg-primary/5 px-4 py-3 text-sm text-gray-700">{children}</div>
  );
}

function sameBound(value: unknown, bound: number | null): boolean {
  if (value === null || value === undefined || value === "") return bound === null;
  return bound !== null && Number(value) === bound;
}

function toNum(v: string): number | null {
  if (v.trim() === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function IcpProfileEditor({ draft, onChange, tab, canEdit, workspaceId }: EditorProps) {
  const disabled = !canEdit;
  const companySizes = useIcpRangeBands(workspaceId, "company_size", ICP_RANGE_PRESETS.companySizes);
  const revenueBands = useIcpRangeBands(workspaceId, "revenue_band", ICP_RANGE_PRESETS.revenueBands);

  /** Multi-value field whose options come from the workspace's ICP options for this field. */
  const multi = (
    key: ListKey,
    label: string,
    hint = "Add multiple values, or type your own and press Enter. Leave empty for no restriction.",
    className?: string,
  ) => (
    <Field label={label} htmlFor={`icp-${key}`} hint={hint} className={className}>
      <IcpOptionsInput
        id={`icp-${key}`}
        workspaceId={workspaceId}
        type={ICP_FIELD_OPTION_TYPES[key]}
        value={(draft[key] as string[]) || []}
        onChange={(next) => onChange({ [key]: next } as Partial<IcpProfileDraft>)}
        disabled={disabled}
      />
    </Field>
  );

  const range = (
    min: keyof IcpProfileDraft,
    max: keyof IcpProfileDraft,
    label: string,
    unit: string,
  ) => (
    <Field label={label} hint={`${unit}; leave blank for no limit.`}>
      <div className="flex gap-2">
        {[min, max].map((k, i) => (
          <Input
            key={k}
            type="number"
            min={0}
            aria-label={`${label} ${i === 0 ? "minimum" : "maximum"}`}
            placeholder={i === 0 ? "Min" : "Max"}
            value={(draft[k] as number | string | null) ?? ""}
            onChange={(e) => onChange({ [k]: toNum(e.target.value) } as Partial<IcpProfileDraft>)}
            disabled={disabled}
            className="h-10 min-w-0 rounded-lg border-gray-200"
          />
        ))}
      </div>
    </Field>
  );

  /** One-click bands (e.g. "51–200") that fill a min/max pair; the inputs stay editable. */
  const bands = (
    min: keyof IcpProfileDraft,
    max: keyof IcpProfileDraft,
    options: IcpRangeBand[],
    label: string,
  ) => (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label={`${label} presets`}>
      {options.map((band) => {
        const active =
          sameBound(draft[min], band.min) && sameBound(draft[max], band.max);
        return (
          <button
            key={band.label}
            type="button"
            disabled={disabled}
            aria-pressed={active}
            onClick={() =>
              onChange(
                (active
                  ? { [min]: null, [max]: null }
                  : { [min]: band.min, [max]: band.max }) as Partial<IcpProfileDraft>,
              )
            }
            className={cn(
              "rounded-full border px-2.5 py-1 text-xs transition-colors disabled:opacity-50",
              active
                ? "border-primary bg-primary/10 font-medium text-primary"
                : "border-gray-200 text-gray-600 hover:border-gray-300 hover:bg-gray-50",
            )}
          >
            {band.label}
          </button>
        );
      })}
    </div>
  );

  const toggle = (
    key: "include_unknown_demographics" | "exclude_customers" | "exclude_competitors",
    label: string,
    opts: { disabled?: boolean } = {},
  ) => (
    <label className="flex items-center gap-3 py-1 text-sm text-gray-800">
      <Switch
        checked={Boolean(draft[key])}
        onCheckedChange={(v) => onChange({ [key]: v } as Partial<IcpProfileDraft>)}
        disabled={disabled || opts.disabled}
      />
      {label}
    </label>
  );

  if (tab === "Overview") {
    return (
      <div className="max-w-3xl">
        <SectionIntro step="01" title="Profile overview">
          Give this ICP a clear name and describe your ideal customer in your own words.
        </SectionIntro>
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          <Field label="ICP name" htmlFor="icp-name">
            <Input
              id="icp-name"
              value={draft.name}
              onChange={(e) => onChange({ name: e.target.value })}
              placeholder="For example: Mid-market MSPs"
              disabled={disabled}
              className="h-10 rounded-lg border-gray-200"
            />
          </Field>
          <div className="hidden md:block" />
          <Field
            label="Describe your ideal customer (optional)"
            htmlFor="icp-description"
            hint="What does the company do, whom does it serve, and why is it a good customer?"
            className="md:col-span-2"
          >
            <Textarea
              id="icp-description"
              value={draft.description}
              onChange={(e) => onChange({ description: e.target.value })}
              rows={4}
              disabled={disabled}
              className="min-h-[104px] rounded-lg border-gray-200"
            />
          </Field>
        </div>
        <Callout>
          <Sparkles className="mr-1.5 inline h-4 w-4 text-primary" />
          The description adds context to account scoring. The structured criteria in{" "}
          <strong>Company fit</strong> control exact filtering.
        </Callout>
      </div>
    );
  }

  if (tab === "Company fit") {
    return (
      <div className="max-w-4xl">
        <SectionIntro step="02" title="Company fit">
          What types of businesses would you like to reach? Empty fields mean no restriction.
        </SectionIntro>
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {multi("industries", "Industries / subindustries")}
          {multi("company_types", "Company type / business model")}
          <div className="space-y-2 md:col-span-2">
            {range("employees_min", "employees_max", "Company size (employees)", "Employees")}
            {bands("employees_min", "employees_max", companySizes, "Company size")}
          </div>
          {multi(
            "operating_markets",
            "Target locations",
            "Add countries, states, or cities. Leave empty for any location.",
          )}
          <Field label="Location guidance">
            <div className="rounded-lg bg-gray-50 px-3 py-2.5 text-xs leading-relaxed text-gray-600">
              Target locations are where your ideal customer companies operate or have a relevant
              presence. Event venue location is configured separately on each event.
            </div>
          </Field>
        </div>
        <details className="mt-6 rounded-lg border border-gray-200 p-4 [&_summary]:cursor-pointer">
          <summary className="text-sm font-semibold text-gray-900">
            Additional company filters (optional)
          </summary>
          <div className="mt-4 grid grid-cols-1 gap-5 md:grid-cols-2">
            {multi(
              "headquarters",
              "Headquarters locations",
              "Only match companies headquartered here. Leave empty for any.",
            )}
            <div className="space-y-2">
              {range("revenue_min_musd", "revenue_max_musd", "Annual revenue", "USD millions")}
              {bands("revenue_min_musd", "revenue_max_musd", revenueBands, "Annual revenue")}
            </div>
            {multi("technologies", "Technologies used", "For example: Salesforce, HubSpot. Press Enter to add.")}
            {multi("keywords", "Company keywords", "For example: compliance, field events. Press Enter to add.")}
            {multi(
              "named_accounts",
              "Named target accounts",
              "Enter company names or domains.",
              "md:col-span-2",
            )}
          </div>
        </details>
      </div>
    );
  }

  if (tab === "People") {
    return (
      <div className="max-w-4xl">
        <SectionIntro step="03" title="Target people">
          Who would you like to connect with at these companies? These criteria don&apos;t change
          which companies fit.
        </SectionIntro>
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {multi("functions", "Departments / functions")}
          {multi("job_titles", "Job titles")}
          {multi("seniority", "Seniority levels")}
        </div>
        <details className="mt-6 rounded-lg border border-gray-200 p-4 [&_summary]:cursor-pointer">
          <summary className="text-sm font-semibold text-gray-900">
            Additional audience criteria · Demographics (optional)
          </summary>
          <p className="mt-2 text-xs text-gray-500">
            Leave age and gender blank to match any audience.
          </p>
          <div className="mt-4 grid grid-cols-1 gap-5 md:grid-cols-2">
            {range("age_min", "age_max", "Age range (optional)", "Age in years")}
            {multi(
              "genders",
              "Gender (optional)",
              "Select one or more, or enter a custom value. Blank means any gender.",
            )}
          </div>
          <div className="mt-3">
            {toggle("include_unknown_demographics", "Keep contacts whose age or gender is unknown")}
          </div>
          <p className="mt-1 text-xs text-gray-500">
            Matching only uses demographic data that is explicitly available. Age and gender are
            never inferred from names, photos, or job titles.
          </p>
        </details>
        <Callout>
          Pana may suggest related titles when searching contacts, but the saved titles stay
          editable. Target roles describe the people within your ideal companies.
        </Callout>
      </div>
    );
  }

  if (tab === "Competitors") {
    return <CompetitorsTab toggle={toggle} workspaceId={workspaceId} canEdit={canEdit} />;
  }

  if (tab === "Priorities") {
    return (
      <div className="max-w-3xl">
        <SectionIntro step="05" title="Priorities & signals">
          These raise a matching account&apos;s priority. An account isn&apos;t excluded when a
          signal is unavailable.
        </SectionIntro>
        <div className="grid grid-cols-1 gap-5">
          <Field label="What makes an account especially valuable?" htmlFor="icp-priority">
            <Textarea
              id="icp-priority"
              value={draft.priority_notes}
              onChange={(e) => onChange({ priority_notes: e.target.value })}
              placeholder="For example: expanding cybersecurity services or investing in field events."
              rows={3}
              disabled={disabled}
              className="min-h-[88px] rounded-lg border-gray-200"
            />
          </Field>
          {multi("preferred_signals", "Buying and event signals")}
        </div>
        <Callout>
          Signals help prioritize accounts. Missing signal data never excludes an otherwise
          matching company.
        </Callout>
      </div>
    );
  }

  return (
    <ExclusionsTab
      draft={draft}
      multi={multi}
      toggle={toggle}
      workspaceId={workspaceId}
      canEdit={canEdit}
    />
  );
}

function ExclusionsTab({ multi, toggle }: any) {
  return (
    <div className="max-w-4xl">
      <SectionIntro step="06" title="Exclusions">
        Define accounts that should be suppressed or labeled separately.
      </SectionIntro>
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        {multi("excluded_industries", "Excluded industries")}
        {multi("excluded_company_types", "Excluded company types")}
        {multi(
          "excluded_domains",
          "Excluded company domains",
          "Use a domain such as example.com to avoid company-name ambiguity.",
          "md:col-span-2",
        )}
      </div>
      <div className="mt-5 space-y-1">
        {toggle("exclude_customers", "Exclude existing customers from new prospect recommendations")}
      </div>
      <Callout>
        Customer status comes from your connected CRM. Accounts with open opportunities are labeled
        as an existing relationship rather than removed. Competitors are managed on the{" "}
        <strong>Competitors</strong> tab.
      </Callout>
    </div>
  );
}

function CompetitorsTab({ toggle, workspaceId, canEdit }: any) {
  const { data: competitors = [] } = useCompetitors(workspaceId);
  return (
    <div className="max-w-4xl">
      <SectionIntro step="04" title="Competitors">
        Add your primary competitors once. This shared workspace list is available to every ICP
        and to competitor intelligence.
      </SectionIntro>
      <CompetitorsManager workspaceId={workspaceId} canEdit={canEdit} />
      <div className="mt-6 rounded-lg border border-gray-200 bg-gray-50/60 p-4">
        {toggle(
          "exclude_competitors",
          "Exclude competitors from prospect recommendations for this ICP",
          { disabled: competitors.length === 0 },
        )}
        <p className="mt-1 text-xs leading-relaxed text-gray-500">
          {competitors.length
            ? "This doesn't hide competitors from event intelligence. The list is shared across all ICPs; this exclusion applies only to the current ICP."
            : "Add a competitor above to enable this exclusion."}
        </p>
      </div>
      <p className="mt-3 text-xs text-gray-500">
        Competitors are also listed on the{" "}
        <Link
          href={workspacePath(workspaceId, "/settings/company-profile")}
          className="font-medium text-primary hover:underline"
        >
          Company profile
        </Link>{" "}
        page.
      </p>
    </div>
  );
}

/** Always-visible snapshot of the profile being edited, shown above the tabs. */
export function ProfileSummary({ draft }: { draft: IcpProfileDraft }) {
  const rows: [string, string][] = [
    ["Company fit", [...draft.industries, ...draft.company_types].join(", ") || "Not defined"],
    ["Size", icpSizeLabel(draft)],
    ["Locations", icpLocations(draft) || "Any location"],
    ["People", [...draft.job_titles, ...draft.seniority].join(", ") || "Not defined"],
  ];
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-lg border border-gray-200 bg-gray-50/60 px-4 py-3 lg:grid-cols-4">
      {rows.map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-[11px] font-medium uppercase tracking-wide text-gray-500">{k}</dt>
          <dd className="mt-0.5 truncate text-sm text-gray-900" title={v}>
            {v}
          </dd>
        </div>
      ))}
    </dl>
  );
}
