// Vendored from olai-frontend/components/business-cards/linkDisplay.ts by scripts/sync-card-render.sh — do not edit here.
type LinkRow = { type?: string; url?: string; label?: string; show_label?: boolean };

/** social_links rows that hold card metadata (labels, tags, dates), not contact links. */
export const CARD_META_LINK_TYPES = new Set([
  "caption",
  "department",
  "accreditations",
  "event",
  "event_date",
  "hours",
  "project",
]);

type CardFields = {
  website?: string | null;
  work_email?: string | null;
  phone_number?: string | null;
  address?: string | null;
  social_links?: LinkRow[] | null;
};

const digits = (value: string) => value.replace(/\D/g, "");

/** Which card field (website, email, phone, address) a displayed value belongs to. */
function fieldOf(form: CardFields, value: string) {
  if (value === (form.website || "").trim()) return "website";
  if (value.toLowerCase() === (form.work_email || "").trim().toLowerCase()) return "email";
  if (value === (form.address || "").trim()) return "address";
  const phone = digits(form.phone_number || "");
  // Templates show the number with its country code / extension; match on digits.
  if (phone.length >= 5 && digits(value.split(/\s*x/i)[0]).endsWith(phone)) return "phone";
  return "";
}

/**
 * Text a card shows for a contact value (website, email, phone, address or a
 * social link): the owner's label when they chose "Show label" for it,
 * otherwise the value itself (passed through `format`, e.g. to drop https://).
 */
export function linkText(
  form: CardFields,
  url: string | null | undefined,
  format: (url: string) => string = (value) => value,
) {
  const value = (url || "").trim();
  if (!value) return "";
  const rows = form.social_links || [];
  const field = fieldOf(form, value);
  if (field) {
    const caption = rows.find((row) => row.type === "caption" && row.url === field);
    if (caption?.show_label && caption.label?.trim()) return caption.label.trim();
  }
  const row = rows.find(
    (item) =>
      item.type !== "caption" &&
      (item.url || "").trim() === value &&
      item.show_label &&
      item.label?.trim(),
  );
  return row?.label?.trim() || format(value);
}
