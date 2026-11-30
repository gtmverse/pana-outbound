/** Pana lifecycle stage labels for Contacts UI. */

export const PANA_LIFECYCLE_STAGES = [
  { value: "contact", label: "Contact" },
  { value: "lead", label: "Lead" },
  { value: "demo_booked", label: "Demo Booked" },
  { value: "opportunity", label: "Opportunity" },
  { value: "customer", label: "Customer" },
] as const;

export type PanaLifecycleStage = (typeof PANA_LIFECYCLE_STAGES)[number]["value"];

/** Legacy API/filter values → canonical stage. */
const LIFECYCLE_ALIASES: Record<string, string> = {
  pipeline: "opportunity",
};

export function normalizePanaLifecycleStage(
  stage: string | null | undefined,
): string {
  const key = (stage || "").trim().toLowerCase();
  if (!key) return "";
  return LIFECYCLE_ALIASES[key] || key;
}

export const PANA_LIFECYCLE_LABELS: Record<string, string> = Object.fromEntries(
  PANA_LIFECYCLE_STAGES.map((s) => [s.value, s.label]),
);

export const PANA_LIFECYCLE_FILTER_OPTIONS = [
  { value: "all", label: "Any lifecycle" },
  ...PANA_LIFECYCLE_STAGES.map((s) => ({ value: s.value, label: s.label })),
];

/** Soft badge colors per stage (aligned with existing lead table pills). */
const PILL_STYLES: Record<string, { className: string }> = {
  contact: {
    className:
      "inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700",
  },
  lead: {
    className:
      "inline-flex items-center rounded-md bg-sky-100 px-2 py-0.5 text-xs font-medium text-sky-800",
  },
  demo_booked: {
    className:
      "inline-flex items-center rounded-md bg-violet-100 px-2 py-0.5 text-xs font-medium text-violet-800",
  },
  opportunity: {
    className:
      "inline-flex items-center rounded-md bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900",
  },
  customer: {
    className:
      "inline-flex items-center rounded-md bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800",
  },
};

export function resolvePanaLifecycleStage(lead: {
  contact?: { pana_lifecycle_stage?: string | null } | null;
}): string {
  const stage = normalizePanaLifecycleStage(
    lead?.contact?.pana_lifecycle_stage,
  );
  return stage || "contact";
}

export function panaLifecycleLabel(stage: string | null | undefined): string {
  const key = normalizePanaLifecycleStage(stage) || "contact";
  return PANA_LIFECYCLE_LABELS[key] || key.replace(/_/g, " ");
}

export function panaLifecyclePillClass(stage: string | null | undefined): string {
  const key = normalizePanaLifecycleStage(stage) || "contact";
  return (
    PILL_STYLES[key]?.className ||
    "inline-flex items-center rounded-md bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-700"
  );
}
