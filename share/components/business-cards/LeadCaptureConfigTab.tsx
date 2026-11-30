import * as Switch from "@radix-ui/react-switch";
import { useRef, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import toast from "react-hot-toast";
import apiClient from "@/lib/apiClient";
import { CONNECTION_FOLLOW_UP_MERGE_VARIABLES } from "@/lib/connectionFollowUpPreview";
import type { LeadCaptureConfig, LeadCaptureField } from "./types";
import { CONNECTION_FOLLOW_UP_DEFAULTS } from "./types";
import { inferCaptureMapsTo } from "./inferCaptureMapsTo";

interface LeadCaptureConfigTabProps {
  value: LeadCaptureConfig;
  onChange: (next: LeadCaptureConfig) => void;
  /** `form` = visitor form only; `followup` = thank-you email toggle only; default = full page */
  variant?: "full" | "form" | "followup";
  /** Required for “Send test” on connection follow-up. */
  workspaceId?: string | null;
}

const FIELD_TYPES = [
  { value: "text", label: "Text" },
  { value: "email", label: "Email" },
  { value: "number", label: "Number" },
  { value: "description", label: "Long text" },
  { value: "dropdown", label: "Dropdown" },
  { value: "checkbox", label: "Checkbox" },
  { value: "file", label: "File (URL)" },
];

/** Shown when turning on lead capture with no fields yet (matches template editor defaults). */
const DEFAULT_LEAD_FIELDS: LeadCaptureField[] = [
  {
    id: "name",
    type: "text",
    label: "Full name",
    required: true,
    maps_to: "display_name",
  },
  {
    id: "email",
    type: "email",
    label: "Work email",
    required: true,
    maps_to: "email",
  },
];

function uid() {
  return `f_${Math.random().toString(36).slice(2, 10)}`;
}

export default function LeadCaptureConfigTab({
  value,
  onChange,
  variant = "full",
  workspaceId,
}: LeadCaptureConfigTabProps) {
  const fields = value.fields ?? [];

  const patch = (partial: Partial<LeadCaptureConfig>) => {
    onChange({ ...value, ...partial });
  };

  const setField = (index: number, f: Partial<LeadCaptureField>) => {
    const next = fields.map((row, i) => {
      if (i !== index) return row;
      const updated: LeadCaptureField = { ...row, ...f };
      if ("label" in f || "type" in f) {
        if (!("maps_to" in f)) {
          const inferred = inferCaptureMapsTo(updated);
          if (inferred) updated.maps_to = inferred;
          else delete updated.maps_to;
        }
      }
      return updated;
    });
    patch({ fields: next });
  };

  const addField = () => {
    const field: LeadCaptureField = {
      id: uid(),
      type: "text",
      label: "New field",
      required: false,
    };
    const inferred = inferCaptureMapsTo(field);
    if (inferred) field.maps_to = inferred;
    patch({
      fields: [...fields, field],
    });
  };

  const removeField = (index: number) => {
    patch({ fields: fields.filter((_, i) => i !== index) });
  };

  const moveField = (index: number, dir: -1 | 1) => {
    const j = index + dir;
    if (j < 0 || j >= fields.length) return;
    const next = [...fields];
    [next[index], next[j]] = [next[j], next[index]];
    patch({ fields: next });
  };

  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const [testSending, setTestSending] = useState(false);

  const insertIntoBody = (
    varName: (typeof CONNECTION_FOLLOW_UP_MERGE_VARIABLES)[number],
  ) => {
    const snippet = `{{${varName}}}`;
    const el = bodyRef.current;
    const cur = value.connection_follow_up_body ?? "";
    if (!el) {
      patch({ connection_follow_up_body: cur + snippet });
      return;
    }
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const next = cur.slice(0, start) + snippet + cur.slice(end);
    patch({ connection_follow_up_body: next });
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + snippet.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const sendTestEmail = async () => {
    if (!workspaceId) {
      toast.error("Workspace not loaded.");
      return;
    }
    setTestSending(true);
    try {
      await apiClient.post(
        `/v1/users/workspaces/${workspaceId}/lead-capture/connection-follow-up-test/`,
        { lead_capture_config: value },
      );
      toast.success("Test email sent to your account email.");
    } catch (e: unknown) {
      const msg =
        e && typeof e === "object" && "message" in e
          ? String((e as { message?: string }).message)
          : "Failed to send test email.";
      toast.error(msg);
    } finally {
      setTestSending(false);
    }
  };

  if (variant === "followup") {
    const dm = Math.max(0, value.connection_follow_up_delay_minutes ?? 30);
    const delayHours = Math.floor(dm / 60);
    const delayMins = dm % 60;
    const formDisabled = !value.enabled;

    return (
      <div className="mx-auto max-w-2xl p-6">
        <h1 className="mb-2 text-2xl font-semibold text-gray-900">
          Follow-up email
        </h1>
        <p className="mb-6 text-sm text-gray-600">
          Thank-you messages use workspace “Lead created” triggers. The
          connection intro below is sent via Resend to the visitor (optional CC
          to you) after a delay.
        </p>

        <div className="mb-8 rounded-xl border border-gray-200 bg-white p-4">
          <div className="flex flex-col gap-1">
            <span className="text-xs font-semibold uppercase text-gray-500">
              Thank-you email to visitor
            </span>
            <p className="mb-2 text-xs text-gray-500">
              Turn off to save the lead without sending workspace thank-you
              triggers.
            </p>
            <Switch.Root
              checked={value.follow_up_email_enabled !== false}
              onCheckedChange={(v) => patch({ follow_up_email_enabled: v })}
              disabled={!value.enabled}
              className={`relative h-7 w-12 rounded-full outline-none transition-colors disabled:opacity-40 ${
                value.follow_up_email_enabled !== false
                  ? "bg-primary"
                  : "bg-gray-200"
              }`}
            >
              <Switch.Thumb className="block h-5 w-5 translate-x-1 rounded-full bg-white transition-transform data-[state=checked]:translate-x-6" />
            </Switch.Root>
          </div>
        </div>

        <div className="rounded-xl border border-gray-200 bg-white p-4 space-y-4">
          <div>
            <span className="text-xs font-semibold uppercase text-gray-500">
              Connection intro (Resend)
            </span>
            <p className="mt-1 text-xs text-gray-500">
              Sent to the lead’s email. You can CC yourself on the same message
              so both of you are on the thread.               Uses{" "}
              <code className="rounded bg-gray-100 px-1">{"{{variable}}"}</code>{" "}
              merge tags.
            </p>
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium text-gray-800">
              Enable connection intro
            </span>
            <Switch.Root
              checked={!!value.connection_follow_up_enabled}
              onCheckedChange={(v) => patch({ connection_follow_up_enabled: v })}
              disabled={formDisabled}
              className={`relative h-7 w-12 rounded-full outline-none transition-colors disabled:opacity-40 ${
                value.connection_follow_up_enabled ? "bg-primary" : "bg-gray-200"
              }`}
            >
              <Switch.Thumb className="block h-5 w-5 translate-x-1 rounded-full bg-white transition-transform data-[state=checked]:translate-x-6" />
            </Switch.Root>
            <p className="text-xs text-gray-500">
              When off, nothing is sent after a lead connects — you can still edit
              the subject and body below. Turn on when you are ready to go live.
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-600">
                Delay (hours)
              </label>
              <input
                type="number"
                min={0}
                max={168}
                value={delayHours}
                onChange={(e) => {
                  const nh = Math.min(
                    168,
                    Math.max(0, parseInt(e.target.value, 10) || 0),
                  );
                  patch({
                    connection_follow_up_delay_minutes: nh * 60 + delayMins,
                  });
                }}
                disabled={formDisabled}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none disabled:opacity-50"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-600">
                Delay (minutes)
              </label>
              <input
                type="number"
                min={0}
                max={59}
                value={delayMins}
                onChange={(e) => {
                  const nm = Math.min(
                    59,
                    Math.max(0, parseInt(e.target.value, 10) || 0),
                  );
                  patch({
                    connection_follow_up_delay_minutes: delayHours * 60 + nm,
                  });
                }}
                disabled={formDisabled}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none disabled:opacity-50"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium text-gray-700">
              Subject
            </label>
            <input
              type="text"
              value={value.connection_follow_up_subject ?? ""}
              onChange={(e) =>
                patch({ connection_follow_up_subject: e.target.value })
              }
              disabled={formDisabled}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none disabled:opacity-50"
              placeholder={CONNECTION_FOLLOW_UP_DEFAULTS.connection_follow_up_subject}
            />
          </div>

          <div>
            <label className="mb-1 block text-sm font-medium text-gray-700">
              Body
            </label>
            <textarea
              ref={bodyRef}
              rows={10}
              value={value.connection_follow_up_body ?? ""}
              onChange={(e) =>
                patch({ connection_follow_up_body: e.target.value })
              }
              disabled={formDisabled}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none disabled:opacity-50"
              placeholder={CONNECTION_FOLLOW_UP_DEFAULTS.connection_follow_up_body}
            />
          </div>

          <div>
            <span className="mb-2 block text-xs font-semibold uppercase text-gray-500">
              Insert variable
            </span>
            <p className="mb-2 text-[11px] text-gray-500">
              Inserts into the body at the cursor (or append). Edit the subject
              field directly — same{" "}
              <code className="rounded bg-gray-100 px-0.5">{"{{name}}"}</code>{" "}
              syntax.
            </p>
            <div className="flex flex-wrap gap-1.5">
              {CONNECTION_FOLLOW_UP_MERGE_VARIABLES.map((v) => (
                <button
                  key={v}
                  type="button"
                  disabled={formDisabled}
                  onClick={() => insertIntoBody(v)}
                  className="rounded border border-gray-200 bg-gray-50 px-2 py-0.5 text-[11px] font-medium text-gray-700 hover:bg-gray-100 disabled:opacity-40"
                  title={`Insert {{${v}}}`}
                >
                  {`{{${v}}}`}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-600">
                Cc (optional, comma-separated)
              </label>
              <input
                type="text"
                value={value.connection_follow_up_cc ?? ""}
                onChange={(e) =>
                  patch({ connection_follow_up_cc: e.target.value })
                }
                disabled={formDisabled}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none disabled:opacity-50"
                placeholder="colleague@company.com"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-gray-600">
                Bcc (optional)
              </label>
              <input
                type="text"
                value={value.connection_follow_up_bcc ?? ""}
                onChange={(e) =>
                  patch({ connection_follow_up_bcc: e.target.value })
                }
                disabled={formDisabled}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none disabled:opacity-50"
              />
            </div>
          </div>

          <label className="flex items-start gap-2 text-sm text-gray-700">
            <input
              type="checkbox"
              checked={value.connection_follow_up_include_member_cc !== false}
              onChange={(e) =>
                patch({
                  connection_follow_up_include_member_cc: e.target.checked,
                })
              }
              disabled={formDisabled}
              className="mt-1 h-4 w-4 rounded border-gray-300"
            />
            <span>
              CC my work email on the same message (so I see the intro with the
              lead)
            </span>
          </label>

          <p className="text-[11px] text-gray-500">
            Live preview with sample data is on the right, like the Virtual
            background tab.
          </p>

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => patch({ ...CONNECTION_FOLLOW_UP_DEFAULTS })}
              disabled={formDisabled}
              className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-800 hover:bg-gray-50 disabled:opacity-40"
            >
              Reset intro to English defaults
            </button>
            <button
              type="button"
              onClick={sendTestEmail}
              disabled={!workspaceId || testSending || formDisabled}
              className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              {testSending ? "Sending…" : "Send test to my email"}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md p-6">
      <h1 className="mb-2 text-2xl font-semibold text-gray-900">
        {variant === "form" ? "Lead capture form" : "Lead capture"}
      </h1>
      <p className="mb-6 text-sm text-gray-600">
        Configure the form <span className="font-medium text-gray-800">visitors</span> see when they open a public card link (
        <code className="rounded bg-gray-100 px-1">/bc/…</code>
        ) — e.g. to leave their email or a message.
      </p>

      <div className="mb-6 flex flex-wrap items-center gap-6 rounded-xl border border-gray-200 bg-white p-4">
        <div className="flex min-w-[200px] flex-col gap-1">
          <span className="text-xs font-semibold uppercase text-gray-500">
            Lead capture mode
          </span>
          <Switch.Root
            checked={!!value.enabled}
            onCheckedChange={(v) => {
              if (v && fields.length === 0) {
                patch({ enabled: true, fields: DEFAULT_LEAD_FIELDS });
              } else {
                patch({ enabled: v });
              }
            }}
            className={`relative h-7 w-12 rounded-full outline-none transition-colors ${
              value.enabled ? "bg-primary" : "bg-gray-200"
            }`}
          >
            <Switch.Thumb className="block h-5 w-5 translate-x-1 rounded-full bg-white transition-transform data-[state=checked]:translate-x-6" />
          </Switch.Root>
          {!value.enabled ? (
            <p className="mt-2 max-w-xs text-xs text-gray-500">
              When off, visitors only see the card on{" "}
              <code className="rounded bg-gray-100 px-1">/bc/…</code> — no form.
            </p>
          ) : null}
        </div>
      </div>
      <p className="mb-6 max-w-lg text-xs leading-relaxed text-gray-500">
        Visitors always land on your full digital card. When lead capture is on, the form
        opens after they tap{" "}
        <span className="font-medium text-gray-700">Connect</span>.
      </p>

      {variant === "full" ? (
        <div className="mb-6 rounded-xl border border-gray-200 bg-white p-4">
          <div className="flex flex-col gap-1">
            <span className="text-xs font-semibold uppercase text-gray-500">
              Thank-you email to visitor
            </span>
            <p className="mb-2 text-xs text-gray-500">
              Uses workspace email triggers for “Lead created” (if configured).
              Turn off to save the lead without sending that message.
            </p>
            <Switch.Root
              checked={value.follow_up_email_enabled !== false}
              onCheckedChange={(v) => patch({ follow_up_email_enabled: v })}
              disabled={!value.enabled}
              className={`relative h-7 w-12 rounded-full outline-none transition-colors disabled:opacity-40 ${
                value.follow_up_email_enabled !== false ? "bg-primary" : "bg-gray-200"
              }`}
            >
              <Switch.Thumb className="block h-5 w-5 translate-x-1 rounded-full bg-white transition-transform data-[state=checked]:translate-x-6" />
            </Switch.Root>
          </div>
        </div>
      ) : null}

      <div className="space-y-3">
        <label className="block text-sm font-medium text-gray-700">
          Form title
        </label>
        <input
          type="text"
          value={value.header?.title ?? ""}
          onChange={(e) =>
            patch({ header: { ...value.header, title: e.target.value } })
          }
          className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none"
          placeholder="Share your info"
        />
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-sm font-medium text-gray-700">
            Button label
          </label>
          <input
            type="text"
            value={value.cta_label ?? "Connect"}
            onChange={(e) => patch({ cta_label: e.target.value })}
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none"
          />
        </div>
        <div>
          <label className="mb-1 block text-sm font-medium text-gray-700">
            Disclaimer
          </label>
          <input
            type="text"
            value={value.disclaimer ?? ""}
            onChange={(e) => patch({ disclaimer: e.target.value })}
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-primary focus:outline-none"
            placeholder="Optional"
          />
        </div>
      </div>

      <div className="mt-8">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-gray-900">Fields</h2>
          <button
            type="button"
            onClick={addField}
            className="text-sm font-medium text-primary hover:text-primary/90"
          >
            + Add field
          </button>
        </div>
        <div className="space-y-3">
          {fields.map((f, i) => (
            <div
              key={f.id}
              className="rounded-xl border border-gray-200 bg-white p-3 space-y-2"
            >
              <div className="flex items-center gap-1 border-b border-gray-100 pb-2">
                <span className="text-[10px] font-medium uppercase text-gray-400">
                  Order {i + 1}
                </span>
                <button
                  type="button"
                  aria-label="Move up"
                  disabled={i === 0}
                  onClick={() => moveField(i, -1)}
                  className="rounded p-1 text-gray-500 hover:bg-gray-100 disabled:opacity-30"
                >
                  <ChevronUp className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  aria-label="Move down"
                  disabled={i === fields.length - 1}
                  onClick={() => moveField(i, 1)}
                  className="rounded p-1 text-gray-500 hover:bg-gray-100 disabled:opacity-30"
                >
                  <ChevronDown className="h-4 w-4" />
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                <input
                  className="min-w-[120px] flex-1 rounded border border-gray-200 px-2 py-1 text-sm"
                  value={f.label}
                  onChange={(e) => setField(i, { label: e.target.value })}
                  placeholder="Label"
                />
                <select
                  className="rounded border border-gray-200 px-2 py-1 text-sm"
                  value={f.type}
                  onChange={(e) => setField(i, { type: e.target.value })}
                >
                  {FIELD_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
                <label className="flex items-center gap-1 text-xs text-gray-600">
                  <input
                    type="checkbox"
                    checked={!!f.required}
                    onChange={(e) =>
                      setField(i, { required: e.target.checked })
                    }
                  />
                  Required
                </label>
                <button
                  type="button"
                  onClick={() => removeField(i)}
                  className="text-xs text-red-600 hover:underline"
                >
                  Remove
                </button>
              </div>
              {f.type === "dropdown" ? (
                <input
                  className="w-full rounded border border-gray-200 px-2 py-1 text-xs"
                  placeholder="Options (comma-separated)"
                  value={(f.options ?? []).join(", ")}
                  onChange={(e) =>
                    setField(i, {
                      options: e.target.value
                        .split(",")
                        .map((s) => s.trim())
                        .filter(Boolean),
                    })
                  }
                />
              ) : null}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
