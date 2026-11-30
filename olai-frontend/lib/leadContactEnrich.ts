import apiClient from "@/lib/apiClient";
import toast from "react-hot-toast";

export type LeadEnrichIdentity = {
  id?: string;
  email?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  display_name?: string | null;
  company?: string | null;
  linkedin_url?: string | null;
  phone?: string | null;
  job_title?: string | null;
  website?: string | null;
};

export type ContactEnrichFocus = "email" | "phone";

export type PersistedLeadEnrichment = {
  status?: string;
  lead_id?: string;
  email?: string;
  phone?: string;
  phone_pending?: boolean;
  phone_reveal_requested?: boolean;
  phone_webhook_unreachable?: boolean;
  email_reveal_requested?: boolean;
  first_name?: string;
  last_name?: string;
  display_name?: string;
  company?: string;
  job_title?: string;
  website?: string;
  linkedin_url?: string;
  error?: string;
};

const PERSISTED_LEAD_FIELDS = [
  "email",
  "phone",
  "first_name",
  "last_name",
  "display_name",
  "company",
  "job_title",
  "website",
  "linkedin_url",
] as const;

export function hasLeadEnrichMatchKeys(lead: LeadEnrichIdentity): boolean {
  return Boolean(
    lead.email?.trim() ||
      lead.first_name?.trim() ||
      lead.last_name?.trim() ||
      lead.display_name?.trim() ||
      lead.company?.trim() ||
      lead.linkedin_url?.trim(),
  );
}

export function hasLeadContactValue(value?: string | null): boolean {
  return Boolean(value && String(value).trim());
}

export function applyPersistedLeadEnrichment<T extends LeadEnrichIdentity>(
  lead: T,
  data: PersistedLeadEnrichment,
  focus?: ContactEnrichFocus,
): T {
  if (focus === "email") {
    return hasLeadContactValue(data.email)
      ? { ...lead, email: data.email }
      : lead;
  }
  if (focus === "phone") {
    return hasLeadContactValue(data.phone)
      ? { ...lead, phone: data.phone }
      : lead;
  }
  const next = { ...lead };
  for (const key of PERSISTED_LEAD_FIELDS) {
    const incoming = data[key];
    if (typeof incoming === "string" && incoming.trim()) {
      (next as LeadEnrichIdentity)[key] = incoming;
    }
  }
  return next;
}

export function contactEnrichSuccessMessage({
  focus,
  missingEmail,
  missingPhone,
  email,
  phone,
  phonePending,
  phoneRevealRequested,
  phoneWebhookUnreachable,
  emailRevealRequested,
}: {
  focus?: ContactEnrichFocus;
  missingEmail: boolean;
  missingPhone: boolean;
  email?: string | null;
  phone?: string | null;
  phonePending?: boolean;
  phoneRevealRequested?: boolean;
  phoneWebhookUnreachable?: boolean;
  emailRevealRequested?: boolean;
}): string {
  const gotEmail = missingEmail && hasLeadContactValue(email);
  const gotPhone = missingPhone && hasLeadContactValue(phone);

  if (focus === "phone") {
    if (gotPhone) return "Phone found";
    if (phonePending) {
      return "Looking up phone number. It may appear shortly.";
    }
    if (!phoneRevealRequested && !phoneWebhookUnreachable) {
      return "No phone number found. Turn on Find phone numbers in Settings → General.";
    }
    return "No phone number found";
  }

  if (focus === "email") {
    if (gotEmail) return "Email found";
    if (!emailRevealRequested) {
      return "No email address found. Turn on Find personal email addresses in Settings → General.";
    }
    return "No email address found";
  }

  if (gotEmail && gotPhone) return "Email and phone found";
  if (gotEmail && phonePending) {
    return "Email found. Phone may arrive shortly.";
  }
  if (gotEmail) return "Email found";
  if (gotPhone) return "Phone found";
  if (phonePending && missingPhone) {
    return "Looking up phone number. It may appear shortly.";
  }
  return "No new email or phone found";
}

export function contactEnrichErrorMessage(
  focus?: ContactEnrichFocus,
  message?: string | null,
): string {
  const isApolloNoData = /no enrichment data found/i.test(message || "");
  if (focus === "phone" && (isApolloNoData || !message)) {
    return "No phone number found";
  }
  if (focus === "email" && isApolloNoData) {
    return "No email address found";
  }
  return message || "Failed to enrich lead";
}

const PHONE_POLL_DELAYS_MS = [2500, 5000, 10000];

export async function pollLeadPhoneReveal({
  workspaceId,
  leadId,
}: {
  workspaceId: string;
  leadId: string;
}): Promise<string | null> {
  for (const delay of PHONE_POLL_DELAYS_MS) {
    await new Promise((resolve) => setTimeout(resolve, delay));
    try {
      const response = await apiClient.get(
        `/v1/${workspaceId}/leads/${leadId}/`,
      );
      const lead = response?.data || response;
      if (hasLeadContactValue(lead?.phone)) {
        return String(lead.phone).trim();
      }
    } catch {
      // Webhook may still be in flight.
    }
  }
  return null;
}

export async function enrichSavedLeadContact({
  workspaceId,
  lead,
  focus,
  onStart,
  onSuccess,
  onFinally,
  onPhoneFound,
  onPhonePendingEnd,
}: {
  workspaceId: string;
  lead: LeadEnrichIdentity;
  focus?: ContactEnrichFocus;
  onStart?: (leadId: string) => void;
  onSuccess?: (leadId: string, data: PersistedLeadEnrichment) => void;
  onFinally?: () => void;
  onPhoneFound?: (leadId: string, phone: string) => void;
  onPhonePendingEnd?: (leadId: string) => void;
}): Promise<PersistedLeadEnrichment | null> {
  if (!hasLeadEnrichMatchKeys(lead)) {
    toast.error("Add a name, company, LinkedIn URL, or email first");
    return null;
  }

  const leadId = String(lead.id || "");
  if (!workspaceId || !leadId) {
    toast.error("Failed to enrich lead");
    return null;
  }

  onStart?.(leadId);
  let data: PersistedLeadEnrichment | null = null;
  try {
    const response = await apiClient.post(
      `/v1/${workspaceId}/leads/${leadId}/enrich/`,
      focus ? { focus } : {},
    );
    data = response?.data || response || {};
    onSuccess?.(leadId, data);
    toast.success(
      contactEnrichSuccessMessage({
        focus,
        missingEmail: !hasLeadContactValue(lead.email),
        missingPhone: !hasLeadContactValue(lead.phone),
        email: data.email,
        phone: data.phone,
        phonePending: Boolean(data.phone_pending),
        phoneRevealRequested: Boolean(data.phone_reveal_requested),
        phoneWebhookUnreachable: Boolean(data.phone_webhook_unreachable),
        emailRevealRequested: data.email_reveal_requested !== false,
      }),
    );
  } catch (error: any) {
    toast.error(contactEnrichErrorMessage(focus, error?.message));
    data = null;
  } finally {
    onFinally?.();
  }

  if (
    focus === "phone" &&
    data?.phone_pending &&
    !hasLeadContactValue(data.phone) &&
    !hasLeadContactValue(lead.phone)
  ) {
    const phone = await pollLeadPhoneReveal({ workspaceId, leadId });
    if (phone) {
      onPhoneFound?.(leadId, phone);
      toast.success("Phone found");
    }
    onPhonePendingEnd?.(leadId);
  }

  return data;
}
