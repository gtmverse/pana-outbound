import { useEffect, useMemo, useState, type ReactNode } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import {
  Armchair,
  Check,
  CircleSlash,
  ExternalLink,
  FileCheck2,
  Globe,
  Hourglass,
  KeyRound,
  Loader2,
  MailCheck,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Undo2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { SectionLoader } from "@/components/ui/loader";
import { cn } from "@/lib/utils";
import {
  REGISTRATION_MODE_OPTIONS,
  getHostingSettings,
  getHostingStats,
  updateHostingSettings,
  type HostingSettings,
  type RegistrationMode,
} from "@/lib/eventHosting";

type Draft = Pick<
  HostingSettings,
  | "registration_mode"
  | "registration_open"
  | "capacity"
  | "waitlist_enabled"
  | "access_code"
  | "allow_self_cancel"
  | "consent"
>;

function toDraft(s: HostingSettings): Draft {
  return {
    registration_mode: s.registration_mode,
    registration_open: s.registration_open,
    capacity: s.capacity,
    waitlist_enabled: s.waitlist_enabled,
    access_code: s.access_code,
    allow_self_cancel: s.allow_self_cancel,
    consent: { ...s.consent },
  };
}

/** Stable string for change detection: ignores key order, empty consent fields and capacity (tracked as text). */
function comparable(d: Draft): string {
  const consent = Object.fromEntries(
    Object.entries(d.consent ?? {})
      .filter(([, v]) => v !== "" && v !== false && v != null)
      .sort(([a], [b]) => a.localeCompare(b)),
  );
  return JSON.stringify([
    d.registration_mode,
    d.registration_open,
    d.waitlist_enabled,
    d.access_code.trim(),
    d.allow_self_cancel,
    consent,
  ]);
}

const MODE_ICONS: Record<RegistrationMode, typeof Globe> = {
  open: Globe,
  approval: ShieldCheck,
  invite_only: MailCheck,
};

const CAPACITY_PRESETS = [50, 100, 250, 500];

const inputClass =
  "h-10 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-900 outline-none transition placeholder:text-gray-400 focus:border-gray-300 focus:ring-4 focus:ring-gray-100 disabled:cursor-not-allowed disabled:opacity-60 dark:border-border dark:bg-card dark:text-gray-100 dark:focus:ring-muted";

function generateCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = new Uint32Array(6);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

// ── Building blocks ──────────────────────────────────────────────────────

function Section({
  icon: Icon,
  title,
  description,
  children,
}: {
  icon: typeof Globe;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-2xl border border-gray-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,.04)] dark:border-border dark:bg-card">
      <header className="flex items-start gap-3 border-b border-gray-100 px-5 py-4 dark:border-border">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900">
          <Icon className="h-4 w-4" aria-hidden />
        </span>
        <div>
          <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">{title}</h3>
          <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">{description}</p>
        </div>
      </header>
      <div className="space-y-5 p-5">{children}</div>
    </section>
  );
}

function Field({ label, htmlFor, hint, children }: { label: string; htmlFor: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-xs font-semibold text-gray-800 dark:text-gray-200">
        {label}
      </label>
      {children}
      {hint ? <p className="text-[11px] leading-relaxed text-gray-500 dark:text-gray-400">{hint}</p> : null}
    </div>
  );
}

function ToggleRow({
  id,
  icon: Icon,
  label,
  description,
  checked,
  onChange,
  disabled,
}: {
  id: string;
  icon: typeof Globe;
  label: string;
  description: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label
      htmlFor={id}
      className={cn(
        "flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition-colors",
        checked
          ? "border-gray-200 bg-gray-50/70 dark:border-border dark:bg-muted/30"
          : "border-gray-200/70 bg-white hover:bg-gray-50/50 dark:border-border dark:bg-card",
        disabled && "cursor-not-allowed opacity-70",
      )}
    >
      <span
        className={cn(
          "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors",
          checked ? "bg-primary/10 text-primary" : "bg-gray-100 text-gray-400 dark:bg-muted",
        )}
      >
        <Icon className="h-3.5 w-3.5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-gray-900 dark:text-gray-100">{label}</span>
        <span className="mt-0.5 block text-xs leading-relaxed text-gray-500 dark:text-gray-400">{description}</span>
      </span>
      <Switch id={id} checked={checked} onCheckedChange={onChange} disabled={disabled} className="mt-0.5" />
    </label>
  );
}

function SummaryRow({ label, value, tone }: { label: string; value: ReactNode; tone?: "good" | "muted" | "warn" }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2 text-xs">
      <span className="text-gray-500 dark:text-gray-400">{label}</span>
      <span
        className={cn(
          "text-right font-semibold",
          tone === "good" && "text-emerald-600 dark:text-emerald-400",
          tone === "warn" && "text-amber-600 dark:text-amber-400",
          tone === "muted" && "text-gray-400",
          !tone && "text-gray-900 dark:text-gray-100",
        )}
      >
        {value}
      </span>
    </div>
  );
}

// ── Page ─────────────────────────────────────────────────────────────────

export default function EventRegistrationSettings({
  event,
  workspaceId,
  canEdit,
}: {
  event: { id: string };
  workspaceId: string;
  canEdit: boolean;
}) {
  const settingsSWR = useSWR(["event-hosting-settings", event.id], () =>
    getHostingSettings(workspaceId, event.id),
  );
  const statsSWR = useSWR(["event-hosting-stats", event.id], () => getHostingStats(workspaceId, event.id), {
    refreshInterval: 30000,
  });
  const [draft, setDraft] = useState<Draft | null>(null);
  const [capacityText, setCapacityText] = useState("");
  const [saving, setSaving] = useState(false);

  const reset = (s: HostingSettings) => {
    setDraft(toDraft(s));
    setCapacityText(s.capacity == null ? "" : String(s.capacity));
  };

  useEffect(() => {
    if (settingsSWR.data) reset(settingsSWR.data);
  }, [settingsSWR.data]);

  const dirty = useMemo(() => {
    const saved = settingsSWR.data;
    if (!saved || !draft) return false;
    const savedCapacity = saved.capacity == null ? "" : String(saved.capacity);
    return comparable(toDraft(saved)) !== comparable(draft) || capacityText !== savedCapacity;
  }, [settingsSWR.data, draft, capacityText]);

  if (settingsSWR.isLoading || !draft) return <SectionLoader />;

  const update = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft((d) => (d ? { ...d, [key]: value } : d));
  const updateConsent = (key: keyof Draft["consent"], value: string | boolean) =>
    setDraft((d) => (d ? { ...d, consent: { ...d.consent, [key]: value } } : d));

  const save = async () => {
    const trimmed = capacityText.trim();
    const capacity = trimmed === "" ? null : Number(trimmed);
    if (capacity !== null && (!Number.isInteger(capacity) || capacity < 1)) {
      toast.error("Capacity must be a whole number above 0, or empty for no limit.");
      return;
    }
    setSaving(true);
    try {
      const saved = await updateHostingSettings(workspaceId, event.id, {
        ...draft,
        capacity,
        access_code: draft.access_code.trim(),
      });
      await settingsSWR.mutate(saved, { revalidate: false });
      statsSWR.mutate();
      toast.success("Registration settings saved");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Could not save settings");
    } finally {
      setSaving(false);
    }
  };

  const disabled = !canEdit || saving;
  const stats = statsSWR.data;
  const capacityNum = capacityText ? Number(capacityText) : null;
  const seatsTaken = stats?.seats_taken ?? 0;
  const seatPct = capacityNum ? Math.min(100, Math.round((seatsTaken / capacityNum) * 100)) : 0;
  const full = capacityNum != null && seatsTaken >= capacityNum;
  const mode = REGISTRATION_MODE_OPTIONS.find((m) => m.value === draft.registration_mode);
  const termsText = (draft.consent.terms_text ?? "").trim();
  const marketingText = (draft.consent.marketing_text ?? "").trim();

  return (
    <div className="grid gap-6 pb-24 xl:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0 space-y-5">
        {/* ── Status banner ─────────────────────────────────────────── */}
        <div
          className={cn(
            "relative overflow-hidden rounded-2xl border p-5 transition-colors",
            draft.registration_open
              ? "border-emerald-200 bg-gradient-to-br from-emerald-50 via-white to-white dark:border-emerald-500/30 dark:from-emerald-500/10 dark:via-card dark:to-card"
              : "border-gray-200 bg-gradient-to-br from-gray-100 via-white to-white dark:border-border dark:from-muted/40 dark:via-card dark:to-card",
          )}
        >
          <div className="flex items-center gap-4">
            <span
              className={cn(
                "relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl",
                draft.registration_open ? "bg-emerald-500 text-white" : "bg-gray-300 text-white dark:bg-muted",
              )}
            >
              {draft.registration_open ? (
                <>
                  <span className="absolute inset-0 animate-ping rounded-xl bg-emerald-400 opacity-25" />
                  <Check className="relative h-5 w-5" strokeWidth={3} aria-hidden />
                </>
              ) : (
                <CircleSlash className="h-5 w-5" aria-hidden />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-base font-semibold text-gray-900 dark:text-gray-100">
                {draft.registration_open ? "Registration is open" : "Registration is closed"}
              </p>
              <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                {draft.registration_open
                  ? "People can register from the event page right now."
                  : "The event page stays live, but no one new can register."}
              </p>
            </div>
            <Switch
              checked={draft.registration_open}
              onCheckedChange={(v) => update("registration_open", v)}
              disabled={disabled}
              aria-label="Registration open"
            />
          </div>
        </div>

        {/* ── Who can register ──────────────────────────────────────── */}
        <Section icon={ShieldCheck} title="Who can register" description="Choose how people get a place at this event.">
          <div className="grid gap-3 sm:grid-cols-3" role="radiogroup" aria-label="Registration mode">
            {REGISTRATION_MODE_OPTIONS.map((opt) => {
              const active = draft.registration_mode === opt.value;
              const Icon = MODE_ICONS[opt.value as RegistrationMode] ?? Globe;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  disabled={disabled}
                  onClick={() => update("registration_mode", opt.value as RegistrationMode)}
                  className={cn(
                    "group relative flex flex-col rounded-xl border p-4 text-left transition-all duration-200",
                    active
                      ? "border-primary bg-primary/[0.04] shadow-[0_6px_20px_-10px_hsl(var(--primary)/.6)] ring-1 ring-primary/30"
                      : "border-gray-200 bg-white hover:-translate-y-0.5 hover:border-gray-300 hover:shadow-md dark:border-border dark:bg-card",
                    disabled && "cursor-not-allowed opacity-70 hover:translate-y-0",
                  )}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={cn(
                        "flex h-9 w-9 items-center justify-center rounded-lg transition-colors",
                        active ? "bg-primary text-white" : "bg-gray-100 text-gray-500 group-hover:bg-gray-200 dark:bg-muted",
                      )}
                    >
                      <Icon className="h-4 w-4" aria-hidden />
                    </span>
                    <span
                      className={cn(
                        "flex h-5 w-5 items-center justify-center rounded-full border-2 transition-colors",
                        active ? "border-primary bg-primary" : "border-gray-300 dark:border-border",
                      )}
                      aria-hidden
                    >
                      {active ? <Check className="h-3 w-3 text-white" strokeWidth={3.5} /> : null}
                    </span>
                  </div>
                  <p className="mt-3 text-sm font-semibold text-gray-900 dark:text-gray-100">{opt.label}</p>
                  <p className="mt-1 text-xs leading-relaxed text-gray-500 dark:text-gray-400">{opt.description}</p>
                </button>
              );
            })}
          </div>

          <Field
            label="Access code"
            htmlFor="reg-access-code"
            hint="Optional. People must enter this code to register. It isn't case-sensitive."
          >
            <div className="flex max-w-md gap-2">
              <div className="relative flex-1">
                <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" aria-hidden />
                <input
                  id="reg-access-code"
                  value={draft.access_code}
                  onChange={(e) => update("access_code", e.target.value)}
                  placeholder="No code needed"
                  className={cn(inputClass, "pl-9 font-mono tracking-wider")}
                  disabled={disabled}
                  autoComplete="off"
                />
              </div>
              {draft.access_code ? (
                <Button type="button" variant="outline" className="h-10" disabled={disabled} onClick={() => update("access_code", "")}>
                  Remove
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  className="h-10 gap-1.5"
                  disabled={disabled}
                  onClick={() => update("access_code", generateCode())}
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden />
                  Generate
                </Button>
              )}
            </div>
          </Field>
        </Section>

        {/* ── Capacity ──────────────────────────────────────────────── */}
        <Section icon={Armchair} title="Capacity and waitlist" description="Cap the number of seats and decide what happens when they run out.">
          <Field
            label="Seats"
            htmlFor="reg-capacity"
            hint="Counts attendees, VIPs, guests and press who are registered or checked in. Speakers, sponsors and staff don't take a seat."
          >
            <div className="flex flex-wrap items-center gap-2">
              <input
                id="reg-capacity"
                inputMode="numeric"
                value={capacityText}
                onChange={(e) => setCapacityText(e.target.value.replace(/[^0-9]/g, ""))}
                placeholder="No limit"
                className={cn(inputClass, "w-[140px] tabular-nums")}
                disabled={disabled}
              />
              <div className="flex flex-wrap gap-1.5">
                {[null, ...CAPACITY_PRESETS].map((n) => {
                  const value = n == null ? "" : String(n);
                  const active = capacityText === value;
                  return (
                    <button
                      key={value || "none"}
                      type="button"
                      disabled={disabled}
                      onClick={() => setCapacityText(value)}
                      className={cn(
                        "h-8 rounded-full border px-3 text-xs font-medium tabular-nums transition-colors",
                        active
                          ? "border-gray-900 bg-gray-900 text-white dark:border-gray-100 dark:bg-gray-100 dark:text-gray-900"
                          : "border-gray-200 bg-white text-gray-600 hover:border-gray-300 hover:text-gray-900 dark:border-border dark:bg-card dark:text-gray-300",
                      )}
                    >
                      {n == null ? "No limit" : n}
                    </button>
                  );
                })}
              </div>
            </div>
          </Field>

          {capacityNum ? (
            <div className="rounded-xl border border-gray-100 bg-gray-50/70 p-3.5 dark:border-border dark:bg-muted/30">
              <div className="flex items-baseline justify-between text-xs">
                <span className="font-medium text-gray-700 dark:text-gray-300">Seats taken</span>
                <span className="tabular-nums text-gray-500">
                  <span className="font-semibold text-gray-900 dark:text-gray-100">{seatsTaken}</span> / {capacityNum}
                </span>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-gray-200/80 dark:bg-muted">
                <div
                  className={cn(
                    "h-full rounded-full transition-[width] duration-700",
                    full ? "bg-red-500" : seatPct >= 80 ? "bg-amber-500" : "bg-emerald-500",
                  )}
                  style={{ width: `${seatPct}%` }}
                />
              </div>
              <p className="mt-2 text-[11px] text-gray-500 dark:text-gray-400">
                {full
                  ? draft.waitlist_enabled
                    ? "Full — new registrations join the waitlist."
                    : "Full — new registrations are turned away."
                  : `${Math.max(capacityNum - seatsTaken, 0)} seats left`}
              </p>
            </div>
          ) : null}

          <div className="space-y-2.5">
            <ToggleRow
              id="reg-waitlist"
              icon={Hourglass}
              label="Waitlist when full"
              description="New registrations join a waitlist. When a seat frees up, the person waiting longest gets it and receives their pass."
              checked={draft.waitlist_enabled}
              onChange={(v) => update("waitlist_enabled", v)}
              disabled={disabled}
            />
            <ToggleRow
              id="reg-self-cancel"
              icon={Undo2}
              label="Attendees can cancel"
              description="Lets people cancel a free registration from their attendee page, which frees their seat."
              checked={draft.allow_self_cancel}
              onChange={(v) => update("allow_self_cancel", v)}
              disabled={disabled}
            />
          </div>
        </Section>

        {/* ── Consent ───────────────────────────────────────────────── */}
        <Section icon={FileCheck2} title="Consent wording" description="What people agree to when they register. Shown as checkboxes on the form.">
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_260px]">
            <div className="space-y-4">
              <Field label="Event terms" htmlFor="reg-terms">
                <textarea
                  id="reg-terms"
                  rows={3}
                  value={draft.consent.terms_text ?? ""}
                  onChange={(e) => updateConsent("terms_text", e.target.value)}
                  placeholder="For example: I agree to the event code of conduct."
                  disabled={disabled}
                  className={cn(inputClass, "h-auto resize-y py-2.5")}
                />
              </Field>
              <Field label="Link to full terms" htmlFor="reg-terms-url">
                <input
                  id="reg-terms-url"
                  type="url"
                  value={draft.consent.terms_url ?? ""}
                  onChange={(e) => updateConsent("terms_url", e.target.value)}
                  placeholder="https://"
                  disabled={disabled}
                  className={inputClass}
                />
              </Field>
              <ToggleRow
                id="reg-terms-required"
                icon={ShieldCheck}
                label="Terms must be accepted"
                description="People can't register without ticking the terms."
                checked={Boolean(draft.consent.terms_required)}
                onChange={(v) => updateConsent("terms_required", v)}
                disabled={disabled}
              />
              <Field label="Marketing opt-in wording" htmlFor="reg-marketing">
                <textarea
                  id="reg-marketing"
                  rows={2}
                  value={draft.consent.marketing_text ?? ""}
                  onChange={(e) => updateConsent("marketing_text", e.target.value)}
                  placeholder="For example: Keep me posted about future events."
                  disabled={disabled}
                  className={cn(inputClass, "h-auto resize-y py-2.5")}
                />
              </Field>
            </div>

            {/* Live preview of what registrants see */}
            <div className="lg:pt-6">
              <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-gray-400">Form preview</p>
              <div className="space-y-3 rounded-xl border border-dashed border-gray-200 bg-gray-50/60 p-4 dark:border-border dark:bg-muted/20">
                {termsText || marketingText ? (
                  <>
                    {termsText ? (
                      <div className="flex items-start gap-2.5">
                        <span className="mt-0.5 h-4 w-4 shrink-0 rounded border border-gray-300 bg-white dark:border-border dark:bg-card" />
                        <p className="text-xs leading-relaxed text-gray-700 dark:text-gray-300">
                          {termsText}
                          {draft.consent.terms_required ? <span className="text-red-500"> *</span> : null}
                          {draft.consent.terms_url ? (
                            <span className="ml-1 inline-flex items-center gap-0.5 font-medium text-primary">
                              Read terms <ExternalLink className="h-3 w-3" aria-hidden />
                            </span>
                          ) : null}
                        </p>
                      </div>
                    ) : null}
                    {marketingText ? (
                      <div className="flex items-start gap-2.5">
                        <span className="mt-0.5 h-4 w-4 shrink-0 rounded border border-gray-300 bg-white dark:border-border dark:bg-card" />
                        <p className="text-xs leading-relaxed text-gray-700 dark:text-gray-300">{marketingText}</p>
                      </div>
                    ) : null}
                    <div className="h-8 rounded-lg bg-gray-900/90 dark:bg-gray-100/90" aria-hidden />
                  </>
                ) : (
                  <p className="py-4 text-center text-xs text-gray-400">
                    Add terms or opt-in wording to see the checkboxes here.
                  </p>
                )}
              </div>
            </div>
          </div>
        </Section>
      </div>

      {/* ── Sticky summary ──────────────────────────────────────────── */}
      <aside className="hidden xl:block">
        <div className="sticky top-6 space-y-4">
          <div className="overflow-hidden rounded-2xl border border-gray-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,.04)] dark:border-border dark:bg-card">
            <div className="border-b border-gray-100 bg-gradient-to-br from-gray-50 to-white px-4 py-3.5 dark:border-border dark:from-muted/30 dark:to-card">
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-gray-400">At a glance</p>
              <p className="mt-1 text-sm font-semibold text-gray-900 dark:text-gray-100">
                {draft.registration_open ? mode?.label ?? "Open" : "Closed"} registration
              </p>
            </div>
            <div className="divide-y divide-gray-100 px-4 dark:divide-border">
              <SummaryRow
                label="Status"
                value={draft.registration_open ? "Accepting" : "Closed"}
                tone={draft.registration_open ? "good" : "muted"}
              />
              <SummaryRow label="Who" value={mode?.label ?? "—"} />
              <SummaryRow label="Access code" value={draft.access_code ? <span className="font-mono">{draft.access_code}</span> : "None"} tone={draft.access_code ? undefined : "muted"} />
              <SummaryRow
                label="Seats"
                value={capacityNum ? `${seatsTaken} / ${capacityNum}` : `${seatsTaken} · no limit`}
                tone={full ? "warn" : undefined}
              />
              <SummaryRow label="Waitlist" value={draft.waitlist_enabled ? "On" : "Off"} tone={draft.waitlist_enabled ? undefined : "muted"} />
              <SummaryRow label="Self-cancel" value={draft.allow_self_cancel ? "Allowed" : "Off"} tone={draft.allow_self_cancel ? undefined : "muted"} />
              <SummaryRow
                label="Terms"
                value={termsText ? (draft.consent.terms_required ? "Required" : "Optional") : "None"}
                tone={termsText ? undefined : "muted"}
              />
            </div>
          </div>
          {stats ? (
            <div className="grid grid-cols-2 gap-2">
              {[
                ["Registered", stats.registered],
                ["Checked in", stats.checked_in],
                ["Pending", stats.pending],
                ["Waitlist", stats.waitlisted],
              ].map(([label, n]) => (
                <div key={label} className="rounded-xl border border-gray-200/90 bg-white px-3 py-2.5 dark:border-border dark:bg-card">
                  <p className="text-[10px] font-medium text-gray-400">{label}</p>
                  <p className="mt-0.5 text-lg font-semibold tabular-nums text-gray-900 dark:text-gray-100">{n}</p>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </aside>

      {/* ── Unsaved changes bar ─────────────────────────────────────── */}
      {canEdit ? (
        <div
          className={cn(
            "pointer-events-none fixed inset-x-0 bottom-6 z-40 flex justify-center px-4 transition-all duration-300",
            dirty ? "translate-y-0 opacity-100" : "translate-y-6 opacity-0",
          )}
          aria-hidden={!dirty}
        >
          <div className="pointer-events-auto flex items-center gap-3 rounded-2xl border border-gray-800 bg-gray-900 py-2 pl-4 pr-2 text-white shadow-2xl dark:border-gray-200 dark:bg-gray-100 dark:text-gray-900">
            <span className="h-2 w-2 rounded-full bg-amber-400" aria-hidden />
            <span className="text-xs font-medium">You have unsaved changes</span>
            <button
              type="button"
              disabled={saving || !dirty}
              onClick={() => settingsSWR.data && reset(settingsSWR.data)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-gray-300 transition hover:bg-white/10 hover:text-white dark:text-gray-600 dark:hover:bg-black/5 dark:hover:text-gray-900"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden />
              Discard
            </button>
            <button
              type="button"
              disabled={saving || !dirty}
              onClick={save}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-semibold text-white shadow-sm transition hover:bg-primary/90 disabled:opacity-70"
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
              {saving ? "Saving…" : "Save changes"}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
