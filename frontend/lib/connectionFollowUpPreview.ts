import type { LeadCaptureConfig } from "@/components/business-cards/types";
import { CONNECTION_FOLLOW_UP_DEFAULTS } from "@/components/business-cards/types";

/** Labels for lead fields in the editor preview (no real lead yet). */
export const VISITOR_LEAD_PREVIEW: Record<string, string> = {
  lead_first_name: "Visitor",
  lead_last_name: "",
  lead_full_name: "Visitor",
  lead_email: "Visitor's email",
};

export const CONNECTION_FOLLOW_UP_MERGE_VARIABLES = [
  "lead_first_name",
  "lead_last_name",
  "lead_full_name",
  "lead_email",
  "member_name",
  "member_email",
  "company_name",
  "card_url",
] as const;

export type FollowUpMergePreviewContext = {
  lead_first_name: string;
  lead_last_name: string;
  lead_full_name: string;
  lead_email: string;
  member_name: string;
  member_email: string;
  company_name: string;
  card_url: string;
};

/**
 * Merge `{{tags}}` using a full context map (real member + card URL; visitor labels for lead).
 */
export function mergeConnectionFollowUpPreview(
  text: string | undefined,
  context: Record<string, string>,
): string {
  if (!text) return "";
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k: string) =>
    context[k] != null && context[k] !== "" ? String(context[k]) : `{{${k}}}`,
  );
}

export function getFollowUpPreviewSubjectBody(
  config: LeadCaptureConfig,
  context: Record<string, string>,
) {
  const subject = mergeConnectionFollowUpPreview(
    config.connection_follow_up_subject ??
      CONNECTION_FOLLOW_UP_DEFAULTS.connection_follow_up_subject,
    context,
  );
  const body = mergeConnectionFollowUpPreview(
    config.connection_follow_up_body ??
      CONNECTION_FOLLOW_UP_DEFAULTS.connection_follow_up_body,
    context,
  );
  return { subject, body };
}
