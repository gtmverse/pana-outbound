"use client";

import { useMemo, useState } from "react";
import {
  HiOutlinePlus,
  HiOutlineStar,
  HiOutlineTrash,
  HiOutlineXMark,
} from "react-icons/hi2";
import { cn } from "@/lib/utils";
import { RECORD_LINK_TEXT_CLASS } from "@/components/leads/editable-record-value";
import toast from "react-hot-toast";

export type AdditionalEmail = {
  value: string;
  label?: string;
};

export type AdditionalPhone = {
  value: string;
  type?: string;
  label?: string;
  raw?: string;
};

const EMAIL_LABELS = [
  { value: "work", label: "Work" },
  { value: "personal", label: "Personal" },
  { value: "other", label: "Other" },
] as const;

const PHONE_TYPES = [
  { value: "mobile", label: "Mobile" },
  { value: "landline", label: "Landline" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "fax", label: "Fax" },
  { value: "unknown", label: "Other" },
] as const;

function normalizeEmailList(raw: unknown): AdditionalEmail[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => {
      if (typeof item === "string") {
        const value = item.trim();
        return value ? { value, label: "other" } : null;
      }
      if (item && typeof item === "object") {
        const value = String((item as AdditionalEmail).value || "").trim();
        if (!value) return null;
        return {
          value,
          label: String((item as AdditionalEmail).label || "other"),
        };
      }
      return null;
    })
    .filter(Boolean) as AdditionalEmail[];
}

function normalizePhoneList(raw: unknown): AdditionalPhone[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => {
      if (typeof item === "string") {
        const value = item.trim();
        return value ? { value, type: "unknown", label: "" } : null;
      }
      if (item && typeof item === "object") {
        const value = String((item as AdditionalPhone).value || "").trim();
        if (!value) return null;
        return {
          value,
          type: String((item as AdditionalPhone).type || "unknown"),
          label: String((item as AdditionalPhone).label || ""),
          raw: String((item as AdditionalPhone).raw || ""),
        };
      }
      return null;
    })
    .filter(Boolean) as AdditionalPhone[];
}

function phoneTypeLabel(type?: string) {
  return PHONE_TYPES.find((t) => t.value === type)?.label || type || "Phone";
}

function emailLabelText(label?: string) {
  return EMAIL_LABELS.find((t) => t.value === label)?.label || label || "Email";
}

function normalizeTelHref(phone: string) {
  const trimmed = phone.trim();
  if (!trimmed) return "";
  return `tel:${trimmed.replace(/\s/g, "")}`;
}

type PatchFn = (payload: Record<string, unknown>) => Promise<unknown>;

interface LeadAdditionalContactsProps {
  lead: {
    email?: string | null;
    phone?: string | null;
    additional_emails?: unknown;
    additional_phones?: unknown;
  };
  canEdit?: boolean;
  patchLead: PatchFn;
  /** Compact layout for overview tiles */
  compact?: boolean;
  /** Limit which contact groups to render */
  mode?: "all" | "emails" | "phones";
}

export default function LeadAdditionalContacts({
  lead,
  canEdit = false,
  patchLead,
  compact = false,
  mode = "all",
}: LeadAdditionalContactsProps) {
  const emails = useMemo(
    () => normalizeEmailList(lead.additional_emails),
    [lead.additional_emails],
  );
  const phones = useMemo(
    () => normalizePhoneList(lead.additional_phones),
    [lead.additional_phones],
  );

  const [addingEmail, setAddingEmail] = useState(false);
  const [addingPhone, setAddingPhone] = useState(false);
  const [emailDraft, setEmailDraft] = useState("");
  const [emailLabel, setEmailLabel] = useState("work");
  const [phoneDraft, setPhoneDraft] = useState("");
  const [phoneType, setPhoneType] = useState("mobile");
  const [saving, setSaving] = useState(false);

  const primaryEmail = (lead.email || "").trim();
  const primaryPhone = (lead.phone || "").trim();

  const saveEmails = async (next: AdditionalEmail[]) => {
    setSaving(true);
    try {
      await patchLead({ additional_emails: next });
    } catch {
      toast.error("Could not update emails");
      throw new Error("save_failed");
    } finally {
      setSaving(false);
    }
  };

  const savePhones = async (next: AdditionalPhone[]) => {
    setSaving(true);
    try {
      await patchLead({ additional_phones: next });
    } catch {
      toast.error("Could not update phones");
      throw new Error("save_failed");
    } finally {
      setSaving(false);
    }
  };

  const addEmail = async () => {
    const value = emailDraft.trim().toLowerCase();
    if (!value || !value.includes("@")) {
      toast.error("Enter a valid email");
      return;
    }
    if (primaryEmail && value === primaryEmail.toLowerCase()) {
      toast.error("That is already the primary email");
      return;
    }
    if (emails.some((e) => e.value.toLowerCase() === value)) {
      toast.error("Email already listed");
      return;
    }
    await saveEmails([...emails, { value, label: emailLabel }]);
    setEmailDraft("");
    setEmailLabel("work");
    setAddingEmail(false);
  };

  const addPhone = async () => {
    const value = phoneDraft.trim();
    if (!value || value.replace(/\D/g, "").length < 6) {
      toast.error("Enter a valid phone number");
      return;
    }
    const digs = value.replace(/\D/g, "");
    if (primaryPhone && digs === primaryPhone.replace(/\D/g, "")) {
      toast.error("That is already the primary phone");
      return;
    }
    if (phones.some((p) => p.value.replace(/\D/g, "") === digs)) {
      toast.error("Phone already listed");
      return;
    }
    await savePhones([
      ...phones,
      { value, type: phoneType, label: "", raw: value },
    ]);
    setPhoneDraft("");
    setPhoneType("mobile");
    setAddingPhone(false);
  };

  const removeEmail = async (index: number) => {
    await saveEmails(emails.filter((_, i) => i !== index));
  };

  const removePhone = async (index: number) => {
    await savePhones(phones.filter((_, i) => i !== index));
  };

  const makeEmailPrimary = async (index: number) => {
    const chosen = emails[index];
    if (!chosen?.value) return;
    const rest = emails.filter((_, i) => i !== index);
    const nextExtras = primaryEmail
      ? [{ value: primaryEmail, label: "other" }, ...rest]
      : rest;
    setSaving(true);
    try {
      await patchLead({
        email: chosen.value,
        additional_emails: nextExtras.filter(
          (e) => e.value.toLowerCase() !== chosen.value.toLowerCase(),
        ),
      });
      toast.success("Primary email updated");
    } catch {
      toast.error("Could not update primary email");
    } finally {
      setSaving(false);
    }
  };

  const makePhonePrimary = async (index: number) => {
    const chosen = phones[index];
    if (!chosen?.value) return;
    const rest = phones.filter((_, i) => i !== index);
    const nextExtras = primaryPhone
      ? [
          {
            value: primaryPhone,
            type: "unknown",
            label: "",
            raw: primaryPhone,
          },
          ...rest,
        ]
      : rest;
    setSaving(true);
    try {
      await patchLead({
        phone: chosen.value,
        additional_phones: nextExtras.filter(
          (p) =>
            p.value.replace(/\D/g, "") !== chosen.value.replace(/\D/g, ""),
        ),
      });
      toast.success("Primary phone updated");
    } catch {
      toast.error("Could not update primary phone");
    } finally {
      setSaving(false);
    }
  };

  const showEmails =
    (mode === "all" || mode === "emails") &&
    (emails.length > 0 || (canEdit && !compact) || (canEdit && mode === "emails"));
  const showPhones =
    (mode === "all" || mode === "phones") &&
    (phones.length > 0 || (canEdit && !compact) || (canEdit && mode === "phones"));

  if (!showEmails && !showPhones) return null;

  return (
    <div className={cn("space-y-3", compact ? "mt-2" : "mt-1")}>
      {showEmails ? (
        <ContactGroup
          title="More emails"
          compact={compact}
          canEdit={canEdit}
          adding={addingEmail}
          onStartAdd={() => setAddingEmail(true)}
          onCancelAdd={() => {
            setAddingEmail(false);
            setEmailDraft("");
          }}
          addLabel="Add email"
          disabled={saving}
          addForm={
            <div className="flex flex-col gap-1.5">
              <input
                type="email"
                value={emailDraft}
                onChange={(e) => setEmailDraft(e.target.value)}
                placeholder="name@company.com"
                className="h-8 w-full rounded-md border border-gray-200 px-2 text-sm outline-none focus:border-gray-400"
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void addEmail();
                  }
                  if (e.key === "Escape") {
                    setAddingEmail(false);
                    setEmailDraft("");
                  }
                }}
              />
              <div className="flex items-center gap-2">
                <select
                  value={emailLabel}
                  onChange={(e) => setEmailLabel(e.target.value)}
                  className="h-8 rounded-md border border-gray-200 bg-white px-2 text-xs text-gray-700"
                >
                  {EMAIL_LABELS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void addEmail()}
                  className="h-8 rounded-md bg-gray-900 px-2.5 text-xs font-medium text-white hover:bg-gray-800 disabled:opacity-50"
                >
                  Save
                </button>
              </div>
            </div>
          }
        >
          {emails.map((item, index) => (
            <ContactRow
              key={`${item.value}-${index}`}
              value={item.value}
              meta={emailLabelText(item.label)}
              href={`mailto:${item.value}`}
              canEdit={canEdit}
              disabled={saving}
              onMakePrimary={() => void makeEmailPrimary(index)}
              onRemove={() => void removeEmail(index)}
              primaryLabel="Make primary email"
            />
          ))}
          {!emails.length && !addingEmail && !compact ? (
            <p className="text-xs italic text-gray-400">No additional emails</p>
          ) : null}
        </ContactGroup>
      ) : null}

      {showPhones ? (
        <ContactGroup
          title="More phones"
          compact={compact}
          canEdit={canEdit}
          adding={addingPhone}
          onStartAdd={() => setAddingPhone(true)}
          onCancelAdd={() => {
            setAddingPhone(false);
            setPhoneDraft("");
          }}
          addLabel="Add phone"
          disabled={saving}
          addForm={
            <div className="flex flex-col gap-1.5">
              <input
                type="tel"
                value={phoneDraft}
                onChange={(e) => setPhoneDraft(e.target.value)}
                placeholder="+91 98765 43210"
                className="h-8 w-full rounded-md border border-gray-200 px-2 text-sm outline-none focus:border-gray-400"
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void addPhone();
                  }
                  if (e.key === "Escape") {
                    setAddingPhone(false);
                    setPhoneDraft("");
                  }
                }}
              />
              <div className="flex items-center gap-2">
                <select
                  value={phoneType}
                  onChange={(e) => setPhoneType(e.target.value)}
                  className="h-8 rounded-md border border-gray-200 bg-white px-2 text-xs text-gray-700"
                >
                  {PHONE_TYPES.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void addPhone()}
                  className="h-8 rounded-md bg-gray-900 px-2.5 text-xs font-medium text-white hover:bg-gray-800 disabled:opacity-50"
                >
                  Save
                </button>
              </div>
            </div>
          }
        >
          {phones.map((item, index) => (
            <ContactRow
              key={`${item.value}-${index}`}
              value={item.value}
              meta={phoneTypeLabel(item.type)}
              href={normalizeTelHref(item.value)}
              canEdit={canEdit}
              disabled={saving}
              onMakePrimary={() => void makePhonePrimary(index)}
              onRemove={() => void removePhone(index)}
              primaryLabel="Make primary phone"
            />
          ))}
          {!phones.length && !addingPhone && !compact ? (
            <p className="text-xs italic text-gray-400">No additional phones</p>
          ) : null}
        </ContactGroup>
      ) : null}
    </div>
  );
}

function ContactGroup({
  title,
  children,
  canEdit,
  adding,
  onStartAdd,
  onCancelAdd,
  addLabel,
  addForm,
  disabled,
  compact,
}: {
  title: string;
  children: React.ReactNode;
  canEdit: boolean;
  adding: boolean;
  onStartAdd: () => void;
  onCancelAdd: () => void;
  addLabel: string;
  addForm: React.ReactNode;
  disabled?: boolean;
  compact?: boolean;
}) {
  return (
    <div className={cn(!compact && "rounded-md border border-gray-100 bg-gray-50/60 px-2 py-2")}>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <p className="text-[11px] font-medium uppercase tracking-wide text-gray-500">
          {title}
        </p>
        {canEdit && !adding ? (
          <button
            type="button"
            disabled={disabled}
            onClick={onStartAdd}
            className="inline-flex items-center gap-0.5 text-[11px] font-medium text-gray-600 hover:text-gray-900 disabled:opacity-50"
          >
            <HiOutlinePlus className="h-3.5 w-3.5" />
            {addLabel}
          </button>
        ) : null}
        {canEdit && adding ? (
          <button
            type="button"
            onClick={onCancelAdd}
            className="text-gray-400 hover:text-gray-700"
            aria-label="Cancel"
          >
            <HiOutlineXMark className="h-4 w-4" />
          </button>
        ) : null}
      </div>
      <div className="space-y-1.5">{children}</div>
      {adding ? <div className="mt-2">{addForm}</div> : null}
    </div>
  );
}

function ContactRow({
  value,
  meta,
  href,
  canEdit,
  disabled,
  onMakePrimary,
  onRemove,
  primaryLabel,
}: {
  value: string;
  meta: string;
  href?: string;
  canEdit: boolean;
  disabled?: boolean;
  onMakePrimary: () => void;
  onRemove: () => void;
  primaryLabel: string;
}) {
  return (
    <div className="group/contact flex items-start gap-1.5 rounded px-1 py-0.5 hover:bg-white">
      <div className="min-w-0 flex-1">
        {href ? (
          <a
            href={href}
            className={cn("block truncate text-sm", RECORD_LINK_TEXT_CLASS)}
            title={value}
          >
            {value}
          </a>
        ) : (
          <p className="truncate text-sm text-gray-900" title={value}>
            {value}
          </p>
        )}
        <p className="text-[11px] text-gray-500">{meta}</p>
      </div>
      {canEdit ? (
        <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover/contact:opacity-100 focus-within:opacity-100">
          <button
            type="button"
            disabled={disabled}
            onClick={onMakePrimary}
            title={primaryLabel}
            aria-label={primaryLabel}
            className="rounded p-1 text-gray-400 hover:bg-amber-50 hover:text-amber-700 disabled:opacity-50"
          >
            <HiOutlineStar className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={onRemove}
            title="Remove"
            aria-label="Remove"
            className="rounded p-1 text-gray-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-50"
          >
            <HiOutlineTrash className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}
    </div>
  );
}
