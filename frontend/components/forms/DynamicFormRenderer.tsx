// @ts-nocheck
import { useState, useEffect, useRef } from "react";
import { Star, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import type { FormField, FormSettings } from "./field-types";
import {
  NON_INPUT_FIELD_TYPES,
  DEFAULT_SUCCESS_FOLLOWUP_TEXT,
  labelFontSizePx,
  formButtonColor,
} from "./field-types";
import {
  safeEmbedSrc,
  parseEmbedHeight,
  isBusinessEmail,
  BUSINESS_EMAIL_ONLY_ERROR,
} from "./field-utils";
import { FieldHelpText } from "./FieldHelpText";
import { AttendeePassThankYou } from "./AttendeePassThankYou";
import type { AttendeePassInfo } from "@/lib/attendeePass";

import { PhoneCountryCodeSelect } from "@/components/ui/phone-country-code-select";
import { getDialCodeForIso, getIsoForDialCode, parsePhoneForForm } from "@/lib/phoneDialCodes";

function isNonDataField(type: string) {
  return (NON_INPUT_FIELD_TYPES as readonly string[]).includes(type);
}

interface DynamicFormRendererProps {
  fields: FormField[];
  settings: FormSettings;
  onSubmit: (data: Record<string, any>) => Promise<void>;
  submitting?: boolean;
  submitted?: boolean;
  attendeePass?: AttendeePassInfo | null;
  eventId?: string | null;
  inviteData?: any;
  leadMapping?: Record<string, string>;
}

// Pixel-value maps — bypass Tailwind class purging entirely
const HEIGHT_PX: Record<string, number> = { sm: 32, md: 40, lg: 48 };
const RADIUS_PX: Record<string, number>  = { none: 0, sm: 4, md: 6, lg: 12, full: 9999 };

export default function DynamicFormRenderer({
  fields,
  settings,
  onSubmit,
  submitting = false,
  submitted = false,
  attendeePass = null,
  eventId = null,
  inviteData = null,
  leadMapping = {},
}: DynamicFormRendererProps) {
  const [values, setValues] = useState<Record<string, any>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [phoneCodes, setPhoneCodes] = useState<Record<string, string>>({});
  const confettiFired = useRef(false);

  const confettiEnabled = settings.confetti_enabled !== false;
  const isEventRegistration = Boolean(eventId || attendeePass);

  useEffect(() => {
    if (!submitted) {
      confettiFired.current = false;
      return;
    }
    if (!confettiEnabled) return;
    if (typeof window === "undefined" || confettiFired.current) return;
    confettiFired.current = true;

    let cancelled = false;

    import("canvas-confetti").then(({ default: c }) => {
      if (cancelled) return;
      c({
        particleCount: 130,
        spread: 78,
        origin: { y: 0.72 },
        ticks: 200,
        gravity: 0.95,
      });
      window.setTimeout(() => {
        if (cancelled) return;
        c({
          particleCount: 70,
          angle: 55,
          spread: 52,
          origin: { x: 0.08, y: 0.68 },
          ticks: 150,
        });
        c({
          particleCount: 70,
          angle: 125,
          spread: 52,
          origin: { x: 0.92, y: 0.68 },
          ticks: 150,
        });
      }, 240);
      window.setTimeout(() => {
        if (cancelled) return;
        c({
          particleCount: 65,
          spread: 100,
          startVelocity: 28,
          decay: 0.91,
          scalar: 0.85,
          ticks: 120,
          origin: { y: 0.74 },
        });
      }, 460);
    });
    return () => {
      cancelled = true;
    };
  }, [submitted, confettiEnabled]);

  // Pre-fill form from inviteData if available
  useEffect(() => {
    if (!inviteData || !fields?.length) return;
    
    setValues(prev => {
      const newValues = { ...prev };
      
      const phoneFieldId = Object.keys(leadMapping).find(k => leadMapping[k] === "phone");
      const emailFieldId = Object.keys(leadMapping).find(k => leadMapping[k] === "email");
      const firstNameFieldId = Object.keys(leadMapping).find(k => leadMapping[k] === "first_name" || leadMapping[k] === "name");

      const phoneField = phoneFieldId ? fields.find(f => f.id === phoneFieldId) : fields.find(f => f.type === "phone");
      const emailField = emailFieldId ? fields.find(f => f.id === emailFieldId) : fields.find(f => f.type === "email");
      const nameField = firstNameFieldId ? fields.find(f => f.id === firstNameFieldId) : fields.find(f => f.type === "text" && f.label?.toLowerCase().includes("name"));

      if (phoneField && inviteData.phone && !newValues[phoneField.id]) {
        const parsed = parsePhoneForForm(inviteData.phone);
        if (parsed.dial && parsed.national) {
          setPhoneCodes(p => ({ ...p, [phoneField.id]: parsed.dial }));
          newValues[phoneField.id] = parsed.national;
        } else {
          newValues[phoneField.id] = inviteData.phone;
        }
      }
      if (emailField && inviteData.email && !newValues[emailField.id]) {
        newValues[emailField.id] = inviteData.email;
      }
      if (nameField && inviteData.name && !newValues[nameField.id]) {
        newValues[nameField.id] = inviteData.name;
      }
      return newValues;
    });
  }, [inviteData, fields, leadMapping]);

  // ── Style tokens (all inline — no Tailwind purge risk) ───────────
  const heightPx  = HEIGHT_PX[settings?.input_height  ?? "md"] ?? 40;
  const radiusPx  = RADIUS_PX[settings?.input_border_radius ?? "md"] ?? 6;
  const baseInput: React.CSSProperties = {
    height: `${heightPx}px`,
    borderRadius: `${radiusPx}px`,
    ...(settings?.input_border_color ? { borderColor: settings.input_border_color } : {}),
  };
  const labelPx = labelFontSizePx(settings?.label_font_size);
  const headingPx = Math.round(labelPx * 1.125);
  const labelStyle: React.CSSProperties = {
    ...(settings?.label_color ? { color: settings.label_color } : {}),
    fontSize: `${labelPx}px`,
    fontWeight: 500,
  };
  const headingLabelStyle: React.CSSProperties = {
    ...(settings?.label_color ? { color: settings.label_color } : {}),
    fontSize: `${headingPx}px`,
    fontWeight: 600,
  };
  const btnBg       = formButtonColor(settings);
  const btnTextColor = settings?.button_text_color || "#ffffff";
  const isBtnHalf  = settings?.button_width === "half";
  const isCentered = settings?.alignment === "center";

  const set = (id: string, val: any) => {
    setValues((p) => ({ ...p, [id]: val }));
    setErrors((p) => ({ ...p, [id]: "" }));
  };

  const validate = () => {
    const errs: Record<string, string> = {};
    fields.forEach((f) => {
      if (f.required && !isNonDataField(f.type)) {
        const val = values[f.id];
        if (val === undefined || val === null || val === "" || val === false) {
          errs[f.id] = `${f.label} is required`;
        }
      }
      if (f.type === "email" && f.business_email_only && !errs[f.id]) {
        const val = (values[f.id] ?? "").toString().trim();
        if (val && !isBusinessEmail(val)) {
          errs[f.id] = BUSINESS_EMAIL_ONLY_ERROR;
        }
      }
    });
    setErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;
    
    const finalValues = { ...values };
    fields.forEach(f => {
      if (f.type === "phone" || f.type === "whatsapp") {
        const code = phoneCodes[f.id] || "+91";
        let val = (finalValues[f.id] || "").toString().trim();
        if (val) {
          if (val.startsWith("0")) {
            val = val.replace(/^0+/, "");
          }
          finalValues[f.id] = `${code}${val}`;
        }
      }
    });

    await onSubmit(finalValues);
  };

  function buildRows(flds: FormField[]) {
    type Row = { type: "full" | "pair" | "half_single"; fields: FormField[] };
    const rows: Row[] = [];
    let i = 0;
    while (i < flds.length) {
      const f = flds[i];
      const isLayout = (fld: FormField) => ["heading", "divider"].includes(fld.type);
      if (!isLayout(f) && f.width === "half") {
        const next = flds[i + 1];
        if (next && !isLayout(next) && next.width === "half") {
          rows.push({ type: "pair", fields: [f, next] });
          i += 2;
          continue;
        }
        rows.push({ type: "half_single", fields: [f] });
        i++;
        continue;
      }
      rows.push({ type: "full", fields: [f] });
      i++;
    }
    return rows;
  }

  const btnAlign = settings?.button_align ?? "left";
  const btnRowClass =
    btnAlign === "center" ? "justify-center" : btnAlign === "right" ? "justify-end" : "justify-start";

  if (submitted) {
    const message =
      settings?.success_message?.trim() || "Thank you for your submission!";
    const followup =
      (settings?.success_followup_text ?? "").trim() ||
      DEFAULT_SUCCESS_FOLLOWUP_TEXT;
    return (
      <output
        className={cn(
          "w-full max-w-md animate-in fade-in duration-300 text-center mx-auto"
        )}
        aria-live="polite"
      >
        <p
          className="text-4xl sm:text-5xl leading-none mb-4 select-none"
          aria-hidden="true"
        >
          🎉
        </p>
        <h3 className="text-2xl sm:text-[1.65rem] font-semibold tracking-tight text-gray-900 leading-[1.35]">
          {message}
        </h3>
        <p className="mt-5 text-base sm:text-[1.0625rem] leading-[1.65] text-gray-600">
          {followup}
        </p>
        {attendeePass ? <AttendeePassThankYou pass={attendeePass} /> : null}
      </output>
    );
  }

  const renderField = (field: FormField) => {
    const err   = errors[field.id];
    const errStyle: React.CSSProperties = err ? { borderColor: "#f87171" } : {};

    if (field.type === "divider") {
      return <hr key={field.id} className="border-gray-200 w-full" />;
    }
    if (field.type === "heading") {
      return (
        <p key={field.id} className="w-full" style={headingLabelStyle}>
          {field.label}
        </p>
      );
    }

    if (field.type === "embed") {
      let src = safeEmbedSrc(field.embed_url || field.embed_html);
      if (src && typeof window !== "undefined") {
        try {
          const u = new URL(src);
          const host = u.hostname.replace(/^www\./i, "");
          if (host === "calendly.com" && !u.searchParams.get("embed_domain")) {
            u.searchParams.set("embed_domain", window.location.hostname || "localhost");
            src = u.toString();
          }
        } catch {
          /* keep src */
        }
      }
      const ih = parseEmbedHeight(field);
      return (
        <div
          key={field.id}
          className={cn("flex flex-col gap-2 w-full max-w-full", isCentered ? "items-center text-center" : "items-stretch text-left")}
        >
          {field.label ? (
            <span className="font-medium" style={labelStyle}>
              {field.label}
            </span>
          ) : null}
          {src ? (
            <iframe
              title={field.label || "Embedded content"}
              src={src}
              className="w-full max-w-full rounded-lg border border-gray-200 bg-white block shrink-0"
              style={{ height: `${ih}px`, width: "100%" }}
              loading="lazy"
              allowFullScreen
              allow="clipboard-write; fullscreen; autoplay"
            />
          ) : (
            <div className="w-full rounded-lg border border-dashed border-gray-200 bg-gray-50 py-8 px-4 text-center text-xs text-gray-400">
              Add a valid https embed URL in the form editor.
            </div>
          )}
          {field.help_text && (
            <p className="text-xs text-gray-400 mt-0.5">{field.help_text}</p>
          )}
        </div>
      );
    }

    // Base input computed style
    const inputStyle: React.CSSProperties = { ...baseInput, ...errStyle };

    return (
      <div
        key={field.id}
        className={cn("flex flex-col gap-1 w-full", isCentered ? "items-center text-center" : "items-stretch text-left")}
      >
        {/* Label */}
        {field.type !== "checkbox" && (
          <label className="font-medium" style={labelStyle}>
            {field.label}
            {field.required && (
              <span className="text-red-500 ml-0.5" style={{ fontSize: `${labelPx}px` }}>
                *
              </span>
            )}
          </label>
        )}

        {/* ── Input controls ─────────────────────────────── */}
        {["text", "email", "number"].includes(field.type) && (
          <input
            type={field.type === "number" ? "number" : field.type === "email" ? "email" : field.type === "phone" ? "tel" : "text"}
            value={values[field.id] ?? ""}
            onChange={(e) => set(field.id, e.target.value)}
            placeholder={field.placeholder || "Your answer..."}
            style={inputStyle}
            className="w-full px-3 border border-gray-200 bg-white text-sm text-gray-800 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
        )}

        {(field.type === "phone" || field.type === "whatsapp") && (
          <div className="flex w-full">
            <div className="w-[100px] shrink-0 border border-r-0 border-gray-200 bg-gray-50 rounded-l-md overflow-hidden relative">
              <PhoneCountryCodeSelect
                value={
                  phoneCodes[field.id] 
                    ? getIsoForDialCode(phoneCodes[field.id]) 
                    : "IN"
                }
                onValueChange={(iso2) => {
                  setPhoneCodes((p) => ({ ...p, [field.id]: getDialCodeForIso(iso2) }));
                }}
              />
            </div>
            <input
              type="tel"
              value={values[field.id] ?? ""}
              onChange={(e) => set(field.id, e.target.value)}
              placeholder={field.placeholder || "Your answer..."}
              style={{ ...inputStyle, borderTopLeftRadius: 0, borderBottomLeftRadius: 0 }}
              className="w-full px-3 border border-gray-200 bg-white text-sm text-gray-800 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
          </div>
        )}

        {field.type === "textarea" && (
          <textarea
            value={values[field.id] ?? ""}
            onChange={(e) => set(field.id, e.target.value)}
            placeholder={field.placeholder || "Your answer..."}
            rows={3}
            style={{ ...errStyle, borderRadius: `${radiusPx}px`, ...(settings?.input_border_color ? { borderColor: settings.input_border_color } : {}) }}
            className="w-full px-3 py-2 border border-gray-200 bg-white text-sm text-gray-800 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-primary/20 resize-none"
          />
        )}

        {field.type === "date" && (
          <input
            type="date"
            value={values[field.id] ?? ""}
            onChange={(e) => set(field.id, e.target.value)}
            style={inputStyle}
            className="w-full px-3 border border-gray-200 bg-white text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
        )}

        {field.type === "dropdown" && (
          <div className="relative w-full">
            <select
              value={values[field.id] ?? ""}
              onChange={(e) => set(field.id, e.target.value)}
              style={inputStyle}
              className="w-full px-3 border border-gray-200 bg-white text-sm text-gray-800 appearance-none pr-8 focus:outline-none focus:ring-2 focus:ring-primary/20"
            >
              <option value="">{field.placeholder || "Select an option"}</option>
              {(field.options ?? []).map((opt) => (
                <option key={opt} value={opt}>{opt}</option>
              ))}
            </select>
            <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
          </div>
        )}

        {field.type === "radio" && (
          <div className="flex flex-col gap-1.5 w-full">
            {(field.options ?? []).map((opt) => (
              <label key={opt} className="flex items-center gap-2 cursor-pointer text-sm text-gray-700">
                <input
                  type="radio"
                  name={field.id}
                  value={opt}
                  checked={values[field.id] === opt}
                  onChange={() => set(field.id, opt)}
                  className="h-4 w-4 shrink-0 border-gray-300 text-primary accent-primary focus:ring-2 focus:ring-primary/20"
                />
                {opt}
              </label>
            ))}
          </div>
        )}

        {field.type === "multiselect" && (
          <div className="flex flex-col gap-1.5 w-full">
            {(field.options ?? []).map((opt) => {
              const checked = (values[field.id] ?? []).includes(opt);
              return (
                <label key={opt} className="flex items-center gap-2 cursor-pointer text-sm text-gray-700">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => {
                      const cur = values[field.id] ?? [];
                      set(field.id, checked ? cur.filter((v: string) => v !== opt) : [...cur, opt]);
                    }}
                    className="h-4 w-4 shrink-0 rounded-[3px] border-gray-300 text-primary accent-primary focus:ring-2 focus:ring-primary/20"
                  />
                  {opt}
                </label>
              );
            })}
          </div>
        )}

        {field.type === "checkbox" && (
          <label className="flex items-start gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={!!values[field.id]}
              onChange={(e) => set(field.id, e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 rounded-[3px] border-gray-300 text-primary accent-primary focus:ring-2 focus:ring-primary/20"
            />
            <span style={labelStyle}>
              {field.label}
              {field.required && (
                <span className="text-red-500 ml-0.5" style={{ fontSize: `${labelPx}px` }}>
                  *
                </span>
              )}
            </span>
          </label>
        )}

        {field.type === "rating" && (
          <div className="flex gap-1">
            {Array.from({ length: field.max ?? 5 }, (_, i) => i + 1).map((n) => (
              <button key={n} type="button" onClick={() => set(field.id, n)} className="p-0.5">
                <Star className={cn("w-6 h-6 transition-colors", (values[field.id] ?? 0) >= n ? "text-yellow-400 fill-yellow-400" : "text-gray-300")} />
              </button>
            ))}
          </div>
        )}

        {/* Help text — always BELOW the input */}
        {field.help_text && (
          <FieldHelpText centered={isCentered}>{field.help_text}</FieldHelpText>
        )}

        {err && <p className="text-xs text-red-500">{err}</p>}
      </div>
    );
  };

  const rows = buildRows(fields);

  return (
    <form
      onSubmit={handleSubmit}
      className="flex flex-col gap-4 w-full max-w-full items-stretch"
    >
      {rows.map((row, rowIdx) => {
        if (row.type === "pair") {
          return (
            <div key={rowIdx} className="grid grid-cols-2 gap-3 w-full min-w-0">
              {row.fields.map((f) => renderField(f))}
            </div>
          );
        }
        if (row.type === "half_single") {
          return (
            <div key={rowIdx} className="grid grid-cols-2 gap-3 w-full min-w-0">
              <div className="min-w-0">{renderField(row.fields[0])}</div>
              <div className="min-w-0" aria-hidden />
            </div>
          );
        }
        return <div key={rowIdx} className="w-full">{renderField(row.fields[0])}</div>;
      })}

      {/* Submit button */}
      <div className={cn("mt-1 flex w-full", btnRowClass)}>
        <button
          type="submit"
          disabled={submitting}
          style={{
            backgroundColor: btnBg,
            color: btnTextColor,
            borderRadius: `${radiusPx}px`,
            width: isBtnHalf ? "50%" : "100%",
            maxWidth: isBtnHalf ? "50%" : "100%",
            minWidth: isBtnHalf ? "140px" : undefined,
          }}
          className="py-2.5 px-4 text-sm font-medium transition-opacity disabled:opacity-60 shrink-0"
        >
          {submitting ? "Submitting…" : settings?.submit_text || "Submit"}
        </button>
      </div>
    </form>
  );
}
