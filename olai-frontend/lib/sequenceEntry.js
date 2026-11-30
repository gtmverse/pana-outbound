/** Shared sequence audience-mode helpers (no React). */

export const AUTO_TRIGGER_OPTIONS = [
  { value: "lead_created", label: "When a lead is captured" },
  { value: "lead_status_change", label: "When lead status changes" },
  { value: "lead_assigned", label: "When a lead is assigned" },
  {
    value: "event_followup",
    label: "When an event lead is captured (event follow-up)",
  },
  {
    value: "event_registration",
    label: "When someone registers for an event",
  },
];

export const TRIGGER_OPTIONS = [
  ...AUTO_TRIGGER_OPTIONS,
  {
    value: "audience",
    label: "From a list or Contacts view",
  },
  { value: "manual_enrollment", label: "Add people yourself" },
];

export const AUTO_TRIGGER_TYPES = new Set(
  AUTO_TRIGGER_OPTIONS.map((o) => o.value),
);

export const EXIT_ON_REG_DEFAULT_TRIGGERS = new Set([
  "lead_created",
  "event_followup",
]);

export function getEntryMode(triggerType) {
  if (triggerType === "audience") return "list";
  if (triggerType === "manual_enrollment") return "manual";
  return "automatic";
}

export function getEntryFlowLabel(triggerType) {
  const mode = getEntryMode(triggerType);
  if (mode === "list") return "Audience · list or view";
  if (mode === "manual") return "Audience · add people yourself";
  const auto =
    AUTO_TRIGGER_OPTIONS.find((o) => o.value === triggerType)?.label ||
    "Choose what starts the campaign";
  return `Audience · ${auto}`;
}

export function defaultTriggerForMode(modeId, currentType, type = "email") {
  if (modeId === "list") return "audience";
  if (modeId === "manual") return "manual_enrollment";
  
  if (type === "whatsapp") {
    if (currentType === "form_submitted" || currentType === "rsvp_accepted") {
      return currentType;
    }
    return "form_submitted";
  }

  if (AUTO_TRIGGER_TYPES.has(currentType)) return currentType;
  return "lead_created";
}

export function isAudienceSyncEnabled(conditions) {
  if (!conditions || typeof conditions !== "object") return false;
  return conditions.audience_sync === true;
}
