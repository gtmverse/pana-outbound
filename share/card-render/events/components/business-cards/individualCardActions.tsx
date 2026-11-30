// Vendored from frontend/components/business-cards/individualCardActions.tsx by scripts/sync-card-render.sh — do not edit here.
import type { BusinessCard, CardColors } from "./types";
import { fieldCaption } from "./color-palettes";
import { normalizeBusinessCardLayoutId } from "./templates-config";

export function leadFormEnabled(
  form: {
    lead_capture?: { enabled?: boolean };
    lead_capture_config?: { enabled?: boolean };
  } | null | undefined,
) {
  return Boolean(form?.lead_capture?.enabled || form?.lead_capture_config?.enabled);
}

/** Save-button text. Separate from the lead form's Connect label. */
export function saveContactLabel(
  form: Parameters<typeof fieldCaption>[0],
  fallback = "Save my contact",
) {
  return fieldCaption(form, "save_button", fallback);
}

/** Connect-button text. Opens the lead form. */
export function connectButtonLabel(
  form: {
    lead_capture?: { cta_label?: string };
    lead_capture_config?: { cta_label?: string };
  } | null | undefined,
  fallback = "Connect",
) {
  return (
    (form?.lead_capture?.cta_label || form?.lead_capture_config?.cta_label || "").trim() ||
    fallback
  );
}

/**
 * Connect is shown only while the lead form is on for individual cards.
 * Team layouts can keep a designed button when the form is off.
 */
export function showConnectAction(
  form: Parameters<typeof leadFormEnabled>[0],
  requireCardActions?: boolean,
  showWhenLeadOff = false,
) {
  if (leadFormEnabled(form)) return true;
  if (requireCardActions) return false;
  return showWhenLeadOff;
}

export function socialLinksWithCaption(
  form: { social_links?: BusinessCard["social_links"] },
  key: string,
  label: string,
) {
  const links = (form.social_links || []).filter(
    (row) =>
      !(
        String(row.type || "").toLowerCase() === "caption" &&
        String(row.url || "") === key
      ),
  );
  if (label !== "") links.push({ type: "caption", url: key, label });
  return links;
}

/** Layouts that already paint a Save contact button. */
const SAVE_BUILT_IN = new Set([
  "template-13",
  "template-14",
  "template-15",
  "template-21",
  "template-22",
  "template-23",
  "template-24",
  "template-25",
  "template-26",
  "template-27",
  "template-28",
  "template-29",
  "template-30",
  "template-31",
  "template-32",
  "template-33",
  "template-34",
  "template-35",
  "template-36",
  "template-37",
  "template-39",
  "template-40",
  "template-41",
  "template-42",
  "template-43",
  "template-44",
  "template-45",
  "template-46",
  "template-47",
  "template-48",
  "template-49",
  "template-50",
  "template-51",
  "template-52",
  "template-53",
  "template-54",
  "template-55",
  "template-56",
  "template-57",
  "template-58",
  "template-59",
  "template-60",
  "template-61",
  "template-62",
  "template-63",
  "template-64",
  "template-65",
  "template-66",
  "template-67",
  "template-68",
  "template-69",
  "template-70",
  "template-71",
  "template-72",
  "template-73",
]);

/**
 * Layouts that already paint a lead / Connect button.
 * Includes cards whose main action uses the lead label, so we do not add a second Connect under the card.
 */
const LEAD_BUILT_IN = new Set([
  "template-21",
  "template-22",
  "template-23",
  "template-24",
  "template-25",
  "template-27",
  "template-28",
  "template-29",
  "template-30",
  "template-31",
  "template-32",
  "template-33",
  "template-34",
  "template-35",
  "template-36",
  "template-37",
  "template-38",
  "template-39",
  "template-40",
  "template-41",
  "template-42",
  "template-13",
  "template-14",
  "template-15",
  "template-26",
  "template-43",
  "template-44",
  "template-45",
  "template-46",
  "template-47",
  "template-48",
  "template-49",
  "template-50",
  "template-51",
  "template-52",
  "template-53",
  "template-54",
  "template-55",
  "template-56",
  "template-57",
  "template-58",
  "template-59",
  "template-60",
  "template-61",
  "template-62",
  "template-63",
  "template-64",
  "template-65",
  "template-66",
  "template-67",
  "template-68",
  "template-69",
  "template-70",
  "template-71",
  "template-72",
  "template-73",
]);

export function missingIndividualCardActions(layoutId?: string | null) {
  const id = normalizeBusinessCardLayoutId(layoutId);
  return {
    save: !SAVE_BUILT_IN.has(id),
    lead: !LEAD_BUILT_IN.has(id),
  };
}

function leadLabel(form: BusinessCard) {
  return (
    (form.lead_capture?.cta_label || form.lead_capture_config?.cta_label || "").trim() ||
    "Connect"
  );
}

export function IndividualCardActionFallback({
  layoutId,
  form,
  colors,
  onSaveContact,
  onLeadCapture,
}: {
  layoutId?: string | null;
  form: BusinessCard;
  colors?: CardColors;
  onSaveContact?: () => void;
  onLeadCapture?: () => void;
}) {
  const missing = missingIndividualCardActions(layoutId);
  if (!missing.save && !missing.lead) return null;
  const accent = colors?.primary || "#111827";
  return (
    <div className="mt-3 flex w-full flex-col gap-2">
      {missing.save ? (
        <button
          type="button"
          onClick={() => onSaveContact?.()}
          className="flex h-12 w-full items-center justify-center rounded-xl bg-[#111827] px-4 text-sm font-semibold text-white"
        >
          {saveContactLabel(form, "Save my contact")}
        </button>
      ) : null}
      {missing.lead && leadFormEnabled(form) ? (
        <button
          type="button"
          onClick={() => onLeadCapture?.()}
          className="flex h-12 w-full items-center justify-center rounded-xl border bg-white px-4 text-sm font-semibold"
          style={{ borderColor: accent, color: accent }}
        >
          {leadLabel(form)}
        </button>
      ) : null}
    </div>
  );
}
