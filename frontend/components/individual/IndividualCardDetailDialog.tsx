import { useEffect, useMemo, useRef, useState } from "react";
import {
  Award,
  Building2,
  Globe,
  Heading,
  Link as LinkIcon,
  Mail,
  MapPin,
  Phone,
  Trash2,
  User,
  UserRound,
  Users,
} from "lucide-react";
import { SocialLinkIcon } from "@/components/business-cards/SocialLinkIcon";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PhoneCountryCodeSelect } from "@/components/ui/phone-country-code-select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { labelForSocialType, previewUrlForSocialInput, handleFromSocialInput } from "@/lib/businessCardSocialLinks";
import { cn } from "@/lib/utils";

const PHONE_LIKE = new Set(["phone", "signal", "whatsapp", "telegram"]);
const TEXTAREA_TYPES = new Set(["address", "headline", "accreditations"]);
const OPTIONAL_LABEL = new Set([
  "name",
  "designation",
  "department",
  "company_name",
  "accreditations",
  "headline",
  "phone",
  "email",
  "address",
  "event",
  "location",
  "event_date",
]);

/** Card text fields; every other detail (links, email, phone, address) can show its label instead. */
const NO_LINK_DISPLAY = new Set([
  "name",
  "designation",
  "department",
  "company_name",
  "accreditations",
  "headline",
  "event",
  "location",
  "event_date",
  "hours",
]);

const SUGGESTIONS: Record<string, string[]> = {
  instagram: ["Follow me on Instagram"],
  twitter: ["Follow me on X"],
  facebook: ["Follow me on Facebook"],
  linkedin: ["Connect with me on LinkedIn"],
  youtube: ["Watch my YouTube"],
  tiktok: ["Follow me on TikTok"],
  threads: ["Follow me on Threads"],
  snapchat: ["Add me on Snapchat"],
  github: ["See my GitHub"],
  calendly: ["Book a time"],
  whatsapp: ["Message me on WhatsApp"],
  signal: ["Add me on Signal", "Connect with me on Signal"],
  telegram: ["Message me on Telegram"],
  discord: ["Add me on Discord"],
  phone: ["Cell", "Mobile", "Work", "Home"],
  email: ["Work", "Personal"],
  website: ["Visit our website"],
  address: ["Office Address", "Work Address", "Home Address", "Mailing Address"],
  link: ["My website", "Read more"],
};

export type DetailDraft = {
  type: string;
  value: string;
  label: string;
  /** Dialog title override. Falls back to the field type name. */
  heading?: string;
  ext: string;
  international: boolean;
  countryIso: string;
  /** Show the label on the card instead of the URL. */
  showLabel?: boolean;
};

export function fieldTitle(type: string) {
  if (type === "name") return "Name";
  if (type === "designation") return "Job title";
  if (type === "department") return "Department";
  if (type === "company_name") return "Company name";
  if (type === "accreditations") return "Accreditations";
  if (type === "headline") return "Headline";
  if (type === "event") return "Event";
  if (type === "location") return "Location";
  if (type === "event_date") return "Dates";
  if (type === "phone") return "Phone number";
  if (type === "email") return "Email";
  if (type === "website") return "Website";
  if (type === "address") return "Address";
  if (type === "link") return "Link";
  if (type === "twitter") return "X";
  if (type === "cashapp") return "Cash App";
  return labelForSocialType(type);
}

function valueLabel(type: string) {
  return fieldTitle(type);
}

export function IndividualCardDetailDialog({
  open,
  draft,
  canDelete,
  onDraftChange,
  onDone,
  onCancel,
  onDelete,
}: {
  open: boolean;
  draft: DetailDraft | null;
  canDelete: boolean;
  onDraftChange: (patch: Partial<DetailDraft>) => void;
  onDone: () => void;
  onCancel: () => void;
  onDelete: () => void;
}) {
  const [error, setError] = useState("");
  const type = draft?.type || "";

  useEffect(() => {
    setError("");
  }, [open, draft?.type]);
  const title = draft?.heading || fieldTitle(type);
  const labelRequired = !OPTIONAL_LABEL.has(type);
  const linkDisplay = Boolean(type) && !NO_LINK_DISPLAY.has(type);
  const phoneLike = PHONE_LIKE.has(type);
  const suggestions = useMemo(() => {
    const base = SUGGESTIONS[type]
      ? [...SUGGESTIONS[type]]
      : !type || OPTIONAL_LABEL.has(type)
        ? []
        : [`Follow me on ${title}`, `Connect with me on ${title}`];
    const handle = handleFromSocialInput(type, draft?.value || "");
    if (
      handle &&
      !PHONE_LIKE.has(type) &&
      type !== "email" &&
      type !== "website" &&
      type !== "link"
    ) {
      const chip = `@${handle}`;
      if (!base.includes(chip)) base.push(chip);
    }
    return base;
  }, [draft?.value, title, type]);
  const previewUrl = useMemo(
    () => (draft ? previewUrlForSocialInput(type, draft.value) : ""),
    [draft, type],
  );

  function submit() {
    if (!draft) return;
    if (!draft.value.trim()) {
      setError(`Please fill in ${valueLabel(type)}.`);
      return;
    }
    if (labelRequired && !draft.label.trim()) {
      setError("Please add a label.");
      return;
    }
    setError("");
    onDone();
  }

  const openedAtRef = useRef(0);
  const wasOpenRef = useRef(false);
  if (open && !wasOpenRef.current) {
    openedAtRef.current = Date.now();
  }
  wasOpenRef.current = open;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          // Same click that opens the dialog is treated as "outside" and would close it.
          if (Date.now() - openedAtRef.current < 300) return;
          onCancel();
        }
      }}
    >
      <DialogContent
        className="max-w-[420px] gap-0 overflow-hidden p-0 sm:rounded-2xl"
        onPointerDownOutside={(event) => {
          if (Date.now() - openedAtRef.current < 300) event.preventDefault();
        }}
        onInteractOutside={(event) => {
          if (Date.now() - openedAtRef.current < 300) event.preventDefault();
        }}
        onCloseAutoFocus={(event) => event.preventDefault()}
      >
        <div
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
            const target = event.target as HTMLElement | null;
            if (target?.tagName === "TEXTAREA") return;
            event.preventDefault();
            event.stopPropagation();
            submit();
          }}
        >
        <div className="flex items-center gap-2 border-b border-gray-200 px-5 py-4 pr-12">
          <SocialOrFieldIcon type={type} />
          <DialogTitle className="text-base font-semibold text-gray-900">
            {title}
          </DialogTitle>
        </div>

        {draft ? (
          <div className="space-y-4 px-5 py-4">
            {type === "phone" ? (
              <>
                <div className="flex items-end gap-2">
                  <div className="min-w-0 flex-1">
                    <FieldLabel text="Phone number" required />
                    <Input
                      autoFocus
                      type="tel"
                      value={draft.value}
                      onChange={(event) => {
                        setError("");
                        onDraftChange({ value: event.target.value });
                      }}
                      className="mt-1.5 h-11"
                    />
                  </div>
                  <div className="w-[72px]">
                    <p className="text-sm text-gray-500">Ext.</p>
                    <Input
                      value={draft.ext}
                      onChange={(event) =>
                        onDraftChange({ ext: event.target.value })
                      }
                      className="mt-1.5 h-11"
                    />
                  </div>
                </div>
                <label className="flex items-center gap-2 text-sm text-gray-700">
                  <Switch
                    checked={draft.international}
                    onCheckedChange={(checked) =>
                      onDraftChange({ international: Boolean(checked) })
                    }
                  />
                  Use international number
                </label>
                {draft.international ? (
                  <div>
                    <FieldLabel text="Country" />
                    <div className="mt-1.5">
                      <PhoneCountryCodeSelect
                        value={draft.countryIso}
                        onValueChange={(iso) =>
                          onDraftChange({ countryIso: iso })
                        }
                      />
                    </div>
                  </div>
                ) : null}
              </>
            ) : phoneLike ? (
              <div>
                <div className="flex items-end gap-2">
                  <div className="w-[88px]">
                    <FieldLabel text="Country" />
                    <div className="mt-1.5">
                      <PhoneCountryCodeSelect
                        value={draft.countryIso}
                        onValueChange={(iso) =>
                          onDraftChange({ countryIso: iso })
                        }
                        triggerClassName="px-2"
                      />
                    </div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <FieldLabel text={valueLabel(type)} required />
                    <Input
                      autoFocus
                      type="tel"
                      value={draft.value}
                      onChange={(event) => {
                        setError("");
                        onDraftChange({ value: event.target.value });
                      }}
                      className="mt-1.5 h-11"
                    />
                  </div>
                </div>
              </div>
            ) : TEXTAREA_TYPES.has(type) ? (
              <div>
                <FieldLabel text={valueLabel(type)} required />
                <Textarea
                  autoFocus
                  rows={4}
                  value={draft.value}
                  onChange={(event) => {
                    setError("");
                    onDraftChange({ value: event.target.value });
                  }}
                  className="mt-1.5"
                />
              </div>
            ) : (
              <div>
                <FieldLabel text={valueLabel(type)} required />
                <Input
                  autoFocus
                  type={type === "email" ? "email" : "text"}
                  inputMode={
                    type === "email"
                      ? "email"
                      : type === "website" || type === "link"
                        ? "url"
                        : "text"
                  }
                  value={draft.value}
                  onChange={(event) => {
                    setError("");
                    onDraftChange({ value: event.target.value });
                  }}
                  className="mt-1.5 h-11"
                />
                {previewUrl &&
                previewUrl.toLowerCase() !== draft.value.trim().toLowerCase() ? (
                  <p className="mt-2 truncate text-sm text-muted-foreground">
                    {previewUrl}
                  </p>
                ) : null}
              </div>
            )}

            <div>
              <FieldLabel
                text={labelRequired ? "Label" : "Label (optional)"}
                required={labelRequired}
              />
              <Input
                value={draft.label}
                onChange={(event) => {
                  setError("");
                  onDraftChange({ label: event.target.value });
                }}
                className="mt-1.5 h-11"
              />
              {suggestions.length ? (
                <div className="mt-3">
                  <p className="text-xs text-muted-foreground">
                    Here are some suggestions for your label
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {suggestions.map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        onClick={() => onDraftChange({ label: chip })}
                        className={cn(
                          "rounded-full border px-2.5 py-1 text-xs",
                          draft.label === chip
                            ? "border-gray-900 bg-gray-100 text-gray-900"
                            : "border-gray-200 bg-white text-gray-800 hover:bg-gray-50",
                        )}
                      >
                        {chip}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>

            {linkDisplay ? (
              <div>
                <FieldLabel text="Show on card" />
                <div
                  role="radiogroup"
                  aria-label="Show on card"
                  className="mt-1.5 grid grid-cols-2 gap-1 rounded-lg bg-gray-100 p-1"
                >
                  {[
                    { id: false, title: valueLabel(type), hint: draft.value.trim() || "Not added yet" },
                    { id: true, title: "Label", hint: draft.label.trim() || "Add a label above" },
                  ].map((option) => {
                    const active = Boolean(draft.showLabel) === option.id;
                    return (
                      <button
                        key={option.title}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => onDraftChange({ showLabel: option.id })}
                        className={cn(
                          "min-w-0 rounded-md px-3 py-2 text-left transition-colors",
                          active ? "bg-white shadow-sm" : "hover:bg-white/60",
                        )}
                      >
                        <span className="block text-sm font-medium text-gray-900">{option.title}</span>
                        <span className="block truncate text-xs text-gray-500">{option.hint}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {error ? (
              <p className="text-sm text-destructive">{error}</p>
            ) : null}
          </div>
        ) : null}

        <div className="flex items-center justify-between gap-3 border-t border-gray-200 px-5 py-4">
          {canDelete ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-9 w-9 text-gray-700"
              onClick={onDelete}
              aria-label="Delete"
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          ) : (
            <span />
          )}
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                onCancel();
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                submit();
              }}
            >
              Done
            </Button>
          </div>
        </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function FieldLabel({
  text,
  required,
}: {
  text: string;
  required?: boolean;
}) {
  return (
    <Label className="text-sm font-medium text-gray-900">
      {text}
      {required ? <span className="text-destructive"> *</span> : null}
    </Label>
  );
}

function SocialOrFieldIcon({ type }: { type: string }) {
  const className = "h-4 w-4 text-gray-800";
  if (type === "name") return <User className={className} />;
  if (type === "designation") return <UserRound className={className} />;
  if (type === "department") return <Users className={className} />;
  if (type === "company_name") return <Building2 className={className} />;
  if (type === "accreditations") return <Award className={className} />;
  if (type === "headline") return <Heading className={className} />;
  if (type === "phone") return <Phone className={className} />;
  if (type === "email") return <Mail className={className} />;
  if (type === "website") return <Globe className={className} />;
  if (type === "address") return <MapPin className={className} />;
  if (type === "link") return <LinkIcon className={className} />;
  return <SocialLinkIcon type={type} className={className} />;
}
