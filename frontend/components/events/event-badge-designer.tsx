// @ts-nocheck
/**
 * Campaign hub → Badge: design the attendee pass (style, colours, fonts, texts, what shows).
 * Saves to Event.badge_design; the public badge and the "You're registered" pass read it.
 */
import { useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import { AlertTriangle, ArrowRight, BookmarkPlus, Check, Pencil, Plus, Printer, RotateCcw, Smartphone, Ticket, Trash2, X } from "lucide-react";

import apiClient from "@/lib/apiClient";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { EventBadge } from "@/components/badge/EventBadge";
import {
  BADGE_PRESETS,
  BADGE_ROLES,
  BADGE_SHOW_OPTIONS,
  BADGE_TEXT_DEFAULTS,
  badgeContrastWarnings,
  resolveBadgeDesign,
} from "@/components/badge/badge-design";
import { LANDING_GOOGLE_FONTS } from "@/components/landing-pages/landing-google-fonts";
import { LandingImageField } from "@/components/landing-pages/landing-image-field";
import { PrintBadgePreview, printBadges } from "@/components/badge/badge-print";
import { BADGE_PRINT_SIZES, DEFAULT_PRINT_SIZE, badgePrintSize } from "@/components/badge/badge-design";
import { workspacePath } from "@/lib/workspacePath";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  createBadgeTemplate,
  deleteBadgeTemplate,
  editableDesign,
  listBadgeTemplates,
  renameBadgeTemplate,
  sameDesign,
} from "@/lib/badgeTemplates";
import { badgeEventInfo, sampleBadgePass } from "@/lib/badgePass";

const DEFAULT_FONT = "__default__";

function str(v) {
  return v == null ? "" : String(v);
}

function cleanDesign(d) {
  return JSON.parse(JSON.stringify(d || {}));
}

function Section({ title, children, description }) {
  return (
    <section className="space-y-3 border-b border-zinc-100 px-5 py-5 last:border-b-0 dark:border-border">
      <div>
        <h4 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-zinc-500 dark:text-gray-400">{title}</h4>
        {description ? <p className="mt-1 text-xs text-zinc-500 dark:text-gray-400">{description}</p> : null}
      </div>
      {children}
    </section>
  );
}

/** Hex colour with a swatch picker; empty means "use the style's colour". */
function ColorField({ label, value, placeholder, onChange }) {
  const hex = /^#[0-9a-fA-F]{6}$/.test(str(value)) ? value : "";
  return (
    <div className="space-y-1.5">
      <Label className="text-xs text-zinc-600 dark:text-gray-300">{label}</Label>
      <div className="flex items-center gap-2">
        <label
          className="relative h-9 w-9 shrink-0 cursor-pointer overflow-hidden rounded-lg ring-1 ring-zinc-200 dark:ring-border"
          style={{ background: hex || placeholder || "#ffffff" }}
          title="Pick a colour"
        >
          <input
            type="color"
            value={hex || placeholder || "#ffffff"}
            onChange={(e) => onChange(e.target.value)}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          />
        </label>
        <Input
          value={str(value)}
          onChange={(e) => onChange(e.target.value.trim())}
          placeholder={placeholder ? `Auto (${placeholder})` : "Auto"}
          className="h-9 font-mono text-xs"
        />
        {value ? (
          <button
            type="button"
            onClick={() => onChange("")}
            className="shrink-0 text-[11px] font-medium text-zinc-500 hover:text-zinc-900 dark:text-gray-400 dark:hover:text-gray-100"
          >
            Auto
          </button>
        ) : null}
      </div>
    </div>
  );
}

function FontSelect({ label, value, onChange }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs text-zinc-600 dark:text-gray-300">{label}</Label>
      <Select value={value || DEFAULT_FONT} onValueChange={(v) => onChange(v === DEFAULT_FONT ? "" : v)}>
        <SelectTrigger className="h-9 text-sm">
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="max-h-72">
          <SelectItem value={DEFAULT_FONT}>Default</SelectItem>
          {LANDING_GOOGLE_FONTS.map((f) => (
            <SelectItem key={f.id} value={f.id}>
              <span style={{ fontFamily: `"${f.id}"` }}>{f.label}</span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function PresetSwatch({ id, accent }) {
  const header =
    id === "minimal" ? "#ffffff" : id === "midnight" ? "#15151f" : accent;
  const body = id === "midnight" ? "#0c0c12" : id === "bold" ? `${accent}22` : "#ffffff";
  return (
    <div className="h-16 w-full overflow-hidden rounded-lg ring-1 ring-zinc-200 dark:ring-border" style={{ background: body }}>
      {id === "minimal" ? <div className="h-1" style={{ background: accent }} /> : null}
      <div
        className="flex h-8 items-end px-2 pb-1.5"
        style={{
          background:
            id === "ticket" || id === "midnight"
              ? `repeating-radial-gradient(circle at 80% 0%, ${header}, ${header} 3px, ${header}dd 4px, ${header} 6px)`
              : header,
        }}
      >
        <div className="h-1.5 w-10 rounded-sm" style={{ background: id === "minimal" ? "#18181b" : "#ffffffcc" }} />
      </div>
      <div className="flex items-center justify-between px-2 pt-1.5">
        <div className="h-1.5 w-8 rounded-sm" style={{ background: id === "midnight" ? "#fafafa" : "#18181b" }} />
        <div className="h-4 w-4 rounded-[3px] bg-white ring-1 ring-zinc-300" />
      </div>
    </div>
  );
}

const PRESET_NAMES = Object.fromEntries(BADGE_PRESETS.map((p) => [p.id, p.label]));
const HEADER_NAMES = { pattern: "Engraved pattern", solid: "Solid colour", image: "Image" };

function useBadgeContext(event, workspaceId) {
  const { data: settings } = useSWR(
    workspaceId ? ["workspace-settings", workspaceId, "badge-designer"] : null,
    () => apiClient.fetch(`/v1/workspaces/${workspaceId}/settings/`),
  );
  const eventInfo = useMemo(() => badgeEventInfo(event, settings), [event, settings]);
  return eventInfo;
}

function RoleChips({ role, setRole, design }) {
  return (
    <div className="flex flex-wrap items-center justify-center gap-1.5">
      {BADGE_ROLES.map((r) => (
        <button
          key={r.id}
          type="button"
          onClick={() => setRole(r.id)}
          className={cn(
            "rounded-full px-3 py-1 text-xs font-medium transition-colors",
            role === r.id ? "bg-zinc-900 text-white" : "bg-white/90 text-zinc-600 ring-1 ring-zinc-200 hover:text-zinc-900 dark:text-gray-300 dark:ring-border dark:hover:text-gray-100",
          )}
        >
          {design?.roles?.[r.id]?.label || r.label}
        </button>
      ))}
    </div>
  );
}

function ViewToggle({ value, onChange }) {
  return (
    <div className="inline-flex rounded-full bg-white p-0.5 ring-1 ring-zinc-200 dark:ring-border">
      {[
        { id: "digital", label: "Digital pass" },
        { id: "print", label: "Printed badge" },
      ].map((o) => (
        <button
          key={o.id}
          type="button"
          onClick={() => onChange(o.id)}
          className={cn(
            "rounded-full px-3 py-1 text-xs font-semibold transition-colors",
            value === o.id ? "bg-zinc-900 text-white" : "text-zinc-500 hover:text-zinc-900 dark:text-gray-400 dark:hover:text-gray-100",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function SummaryRow({ label, children }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2.5">
      <dt className="text-xs text-zinc-500 dark:text-gray-400">{label}</dt>
      <dd className="min-w-0 text-right text-[13px] font-medium text-zinc-900 dark:text-gray-100">{children}</dd>
    </div>
  );
}

/** The saved badge on its own: what attendees and door staff get today. */
function SavedBadgeShowcase({
  event,
  workspaceId,
  saved,
  eventInfo,
  onEdit,
  applyDesign,
  templates,
  templatesLoading,
  onSaveTemplate,
  onRenameTemplate,
  onDeleteTemplate,
}) {
  const [role, setRole] = useState("attendee");
  const [view, setView] = useState("digital");
  const [printing, setPrinting] = useState(false);
  const [savingSize, setSavingSize] = useState("");

  const setPrintSize = async (id) => {
    if (id === printSize.id) return;
    setSavingSize(id);
    try {
      const next = cleanDesign(saved);
      if (id === DEFAULT_PRINT_SIZE) delete next.print;
      else next.print = { size: id };
      await applyDesign(next);
      toast.success(`Printed badges are now ${badgePrintSize(id).label}`);
    } catch (e) {
      toast.error(e?.message || "Could not change the print size");
    } finally {
      setSavingSize("");
    }
  };
  const roleText = BADGE_ROLES.find((r) => r.id === role)?.label || "Attendee";
  const pass = useMemo(() => sampleBadgePass(eventInfo, role, roleText), [eventInfo, role, roleText]);
  const r = resolveBadgeDesign(pass, saved);
  const isDefault = !Object.keys(saved).length;
  const printSize = badgePrintSize(saved.print?.size);
  const customRoles = BADGE_ROLES.filter((x) => saved.roles?.[x.id]?.label || saved.roles?.[x.id]?.color);
  const hidden = BADGE_SHOW_OPTIONS.filter((o) => !r.show[o.id]);
  const attendanceHref = workspacePath(workspaceId, `/${event.id}?tab=check-in`);

  const printTest = async () => {
    setPrinting(true);
    try {
      await printBadges([pass], printSize.id, saved);
    } finally {
      setPrinting(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl">
      <div className="overflow-hidden rounded-3xl border border-zinc-200 bg-white shadow-sm dark:border-border">
        <div className="grid lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
          {/* Stage */}
          <div className="relative flex flex-col items-center gap-5 overflow-hidden bg-zinc-50 px-6 pb-8 pt-6">
            <div
              aria-hidden
              className="pointer-events-none absolute left-1/2 top-24 h-[420px] w-[420px] -translate-x-1/2 rounded-full opacity-40 blur-3xl"
              style={{ background: r.accent }}
            />
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_1px_1px,#d4d4d8_1px,transparent_0)] bg-[length:20px_20px] opacity-60"
            />
            <div className="relative z-10">
              <ViewToggle value={view} onChange={setView} />
            </div>
            <div className="relative z-10 w-full">
              {view === "digital" ? (
                <EventBadge pass={pass} design={saved} backdrop="#fafafa" />
              ) : (
                <div className="flex flex-col items-center gap-4 py-4">
                  <div className="flex flex-wrap justify-center gap-1.5" role="radiogroup" aria-label="Print size">
                    {BADGE_PRINT_SIZES.map((sz) => (
                      <button
                        key={sz.id}
                        type="button"
                        role="radio"
                        aria-checked={printSize.id === sz.id}
                        disabled={Boolean(savingSize)}
                        onClick={() => void setPrintSize(sz.id)}
                        title={sz.hint}
                        className={cn(
                          "rounded-full px-3 py-1 text-xs font-semibold transition-colors disabled:opacity-60",
                          printSize.id === sz.id
                            ? "bg-zinc-900 text-white"
                            : "bg-white text-zinc-600 ring-1 ring-zinc-200 hover:text-zinc-900",
                        )}
                      >
                        {savingSize === sz.id ? "Saving…" : sz.label}
                      </button>
                    ))}
                  </div>
                  <PrintBadgePreview pass={pass} sizeId={printSize.id} design={saved} maxWidth={340} />
                  <p className="text-[11px] font-medium text-zinc-500 dark:text-gray-400">
                    {printSize.hint} · default for check-in printing
                  </p>
                </div>
              )}
            </div>
            <div className="relative z-10">
              <RoleChips role={role} setRole={setRole} design={saved} />
            </div>
          </div>

          {/* Details */}
          <div className="flex flex-col border-t border-zinc-100 p-6 lg:border-l lg:border-t-0 lg:p-8 dark:border-border">
            <div className="flex items-center gap-2">
              {isDefault ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-zinc-100 px-2.5 py-1 text-[11px] font-semibold text-zinc-600 dark:bg-muted dark:text-gray-300">
                  Default design
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Live for attendees
                </span>
              )}
            </div>
            <h3 className="mt-3 text-xl font-semibold tracking-tight text-zinc-950 dark:text-gray-50">Attendee badge</h3>
            <p className="mt-1 text-sm text-zinc-500 dark:text-gray-400">
              The saved design every attendee gets. Edit it any time; changes apply to existing badges too.
            </p>

            <div className="mt-5 grid grid-cols-3 gap-2">
              {[
                { icon: Ticket, title: "After sign-up", text: "Thank-you screen" },
                { icon: Smartphone, title: "On their phone", text: "Badge page & email link" },
                { icon: Printer, title: "At the door", text: "Printed at check-in" },
              ].map(({ icon: Icon, title, text }) => (
                <div key={title} className="rounded-xl bg-zinc-50 px-3 py-2.5 ring-1 ring-zinc-100 dark:ring-border dark:bg-muted/40">
                  <Icon className="h-4 w-4 text-zinc-500 dark:text-gray-400" />
                  <p className="mt-1.5 text-xs font-semibold text-zinc-900 dark:text-gray-100">{title}</p>
                  <p className="text-[11px] leading-snug text-zinc-500 dark:text-gray-400">{text}</p>
                </div>
              ))}
            </div>

            <dl className="mt-5 divide-y divide-zinc-100 border-y border-zinc-100 dark:divide-border dark:border-border">
              <SummaryRow label="Style">{PRESET_NAMES[r.preset]}</SummaryRow>
              <SummaryRow label="Colours">
                <span className="inline-flex items-center gap-1.5">
                  {[r.accent, r.headerColor, r.bodyColor].map((c, i) => (
                    <span key={i} className="h-4 w-4 rounded-full ring-1 ring-black/10" style={{ background: c }} title={c} />
                  ))}
                </span>
              </SummaryRow>
              <SummaryRow label="Header">{HEADER_NAMES[r.headerStyle]}</SummaryRow>
              <SummaryRow label="Fonts">
                {[saved.fonts?.heading, saved.fonts?.name].filter(Boolean).join(" · ") || "Default"}
              </SummaryRow>
              <SummaryRow label="Print size">
                <Select value={printSize.id} onValueChange={(v) => void setPrintSize(v)} disabled={Boolean(savingSize)}>
                  <SelectTrigger aria-label="Print size for check-in" className="ml-auto h-8 w-auto min-w-[150px] gap-2 text-[13px] font-medium">
                    <SelectValue>{savingSize ? "Saving…" : printSize.label}</SelectValue>
                  </SelectTrigger>
                  <SelectContent align="end">
                    {BADGE_PRINT_SIZES.map((sz) => (
                      <SelectItem key={sz.id} value={sz.id}>
                        <span className="font-medium">{sz.label}</span>
                        <span className="ml-2 text-xs text-zinc-500 dark:text-gray-400">{sz.hint}</span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </SummaryRow>
              <SummaryRow label="Roles">
                {customRoles.length ? (
                  <span className="inline-flex flex-wrap justify-end gap-1">
                    {customRoles.map((x) => {
                      const band = r.role(x.id, x.label);
                      return (
                        <span key={x.id} className="rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide" style={{ background: band.bg, color: band.ink }}>
                          {band.label}
                        </span>
                      );
                    })}
                  </span>
                ) : (
                  "Standard"
                )}
              </SummaryRow>
              <SummaryRow label="Hidden">{hidden.length ? hidden.map((h) => h.label).join(", ") : "Nothing"}</SummaryRow>
            </dl>

            <div className="mt-auto flex flex-wrap items-center gap-2 pt-6">
              <Button type="button" className="h-10" onClick={onEdit}>
                <Pencil className="mr-1.5 h-4 w-4" /> Edit design
              </Button>
              <Button type="button" variant="outline" className="h-10" onClick={printTest} disabled={printing}>
                <Printer className="mr-1.5 h-4 w-4" /> {printing ? "Preparing…" : "Print test"}
              </Button>
              <a
                href={attendanceHref}
                className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-zinc-500 underline-offset-2 hover:text-zinc-900 hover:underline dark:text-gray-400 dark:hover:text-gray-100"
              >
                Print at check-in <ArrowRight className="h-3 w-3" />
              </a>
            </div>
          </div>
        </div>
      </div>

      <MyBadges
        eventInfo={eventInfo}
        saved={saved}
        templates={templates}
        loading={templatesLoading}
        applyDesign={applyDesign}
        onSaveTemplate={onSaveTemplate}
        onRenameTemplate={onRenameTemplate}
        onDeleteTemplate={onDeleteTemplate}
        eventName={event?.name}
      />
    </div>
  );
}

/** A badge design shrunk to a thumbnail (the real badge, scaled). */
function BadgeThumb({ pass, design }) {
  return (
    <div className="pointer-events-none relative h-[230px] overflow-hidden" aria-hidden>
      <div className="absolute left-1/2 top-3 w-[330px] -translate-x-1/2 origin-top scale-[0.58]">
        <EventBadge pass={pass} design={design} size="md" backdrop="#f4f4f5" />
      </div>
    </div>
  );
}

/** My badges: saved designs the workspace can reuse on any event. */
function MyBadges({ eventInfo, saved, templates, loading, applyDesign, onSaveTemplate, onRenameTemplate, onDeleteTemplate, eventName }) {
  const pass = useMemo(() => sampleBadgePass(eventInfo, "attendee", "Attendee"), [eventInfo]);
  const [naming, setNaming] = useState(null); // { mode: "save" } | { mode: "rename", tpl }
  const [busyId, setBusyId] = useState("");
  const currentSaved = templates.some((t) => sameDesign(t.design, saved));

  const applyTemplate = async (tpl) => {
    setBusyId(tpl.id);
    try {
      await applyDesign(editableDesign(tpl.design));
      toast.success(`Now using “${tpl.name}” for this event`);
    } catch (e) {
      toast.error(e?.message || "Could not use this badge");
    } finally {
      setBusyId("");
    }
  };

  const remove = async (tpl) => {
    if (!window.confirm(`Remove “${tpl.name}” from My badges? Events already using it keep their badge.`)) return;
    setBusyId(tpl.id);
    try {
      await onDeleteTemplate(tpl);
    } catch (e) {
      toast.error(e?.message || "Could not remove this badge");
    } finally {
      setBusyId("");
    }
  };

  return (
    <section className="mt-8" aria-labelledby="my-badges-title">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h3 id="my-badges-title" className="text-base font-semibold text-zinc-950 dark:text-gray-50">
            My badges
          </h3>
          <p className="text-sm text-zinc-500 dark:text-gray-400">Saved designs you can use on any event. Using one replaces this event&apos;s badge.</p>
        </div>
        {templates.length ? (
          <span className="text-xs tabular-nums text-zinc-400">{templates.length} saved</span>
        ) : null}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {/* Save the current badge */}
        <button
          type="button"
          onClick={() => setNaming({ mode: "save" })}
          disabled={currentSaved}
          className="group flex min-h-[300px] flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-zinc-200 bg-white p-5 text-center transition hover:border-orange-300 hover:bg-orange-50/40 disabled:cursor-default disabled:opacity-60 disabled:hover:border-zinc-200 disabled:hover:bg-white dark:border-border"
        >
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-orange-100 text-orange-600 transition group-hover:scale-105">
            <Plus className="h-5 w-5" />
          </span>
          <span className="text-sm font-semibold text-zinc-900 dark:text-gray-100">
            {currentSaved ? "This badge is already saved" : "Save this event's badge"}
          </span>
          <span className="max-w-[200px] text-xs text-zinc-500 dark:text-gray-400">
            {currentSaved ? "Edit the design to save a new version." : "Add the current design to My badges to reuse it later."}
          </span>
        </button>

        {loading
          ? [0, 1].map((i) => <div key={i} className="min-h-[300px] animate-pulse rounded-2xl bg-zinc-100 dark:bg-muted" />)
          : templates.map((tpl) => {
              const inUse = sameDesign(tpl.design, saved);
              return (
                <div
                  key={tpl.id}
                  className={cn(
                    "group flex flex-col overflow-hidden rounded-2xl border bg-white transition",
                    inUse ? "border-orange-300 ring-2 ring-orange-400/20" : "border-zinc-200 hover:shadow-md dark:border-border",
                  )}
                >
                  <div className="relative bg-zinc-100">
                    <BadgeThumb pass={pass} design={tpl.design} />
                    {inUse ? (
                      <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-emerald-500 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white shadow">
                        <Check className="h-3 w-3" strokeWidth={3} /> In use
                      </span>
                    ) : null}
                    <div className="absolute right-2 top-2 flex gap-1 opacity-0 transition group-hover:opacity-100 focus-within:opacity-100">
                      <button
                        type="button"
                        onClick={() => setNaming({ mode: "rename", tpl })}
                        className="flex h-7 w-7 items-center justify-center rounded-full bg-white/90 text-zinc-600 shadow hover:text-zinc-900"
                        aria-label={`Rename ${tpl.name}`}
                        title="Rename"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void remove(tpl)}
                        disabled={busyId === tpl.id}
                        className="flex h-7 w-7 items-center justify-center rounded-full bg-white/90 text-zinc-600 shadow hover:text-red-600"
                        aria-label={`Remove ${tpl.name}`}
                        title="Remove from My badges"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-1 flex-col gap-3 p-4">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-zinc-900 dark:text-gray-100">{tpl.name}</p>
                      <p className="text-xs text-zinc-500 dark:text-gray-400">
                        {PRESET_NAMES[tpl.design?.preset || "ticket"]} · {badgePrintSize(tpl.design?.print?.size).label} print
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant={inUse ? "outline" : "default"}
                      className="mt-auto h-9 w-full"
                      disabled={inUse || busyId === tpl.id}
                      onClick={() => void applyTemplate(tpl)}
                    >
                      {inUse ? "Used for this event" : busyId === tpl.id ? "Applying…" : "Use for this event"}
                    </Button>
                  </div>
                </div>
              );
            })}
      </div>

      <TemplateNameDialog
        open={Boolean(naming)}
        onOpenChange={(open) => (open ? null : setNaming(null))}
        title={naming?.mode === "rename" ? "Rename badge" : "Save to My badges"}
        description={naming?.mode === "rename" ? undefined : "Keep this event's badge so you can use it again on any event."}
        initialName={naming?.mode === "rename" ? naming.tpl.name : eventName ? `${eventName} badge` : ""}
        confirmLabel={naming?.mode === "rename" ? "Rename" : "Save badge"}
        onConfirm={(name) =>
          naming?.mode === "rename" ? onRenameTemplate(naming.tpl, name) : onSaveTemplate(name, saved)
        }
      />
    </section>
  );
}

/** Name a design before it goes into My badges (also used to rename). */
function TemplateNameDialog({ open, onOpenChange, title, description, initialName, confirmLabel, onConfirm }) {
  const [name, setName] = useState(initialName || "");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) setName(initialName || "");
  }, [open, initialName]);
  const submit = async (e) => {
    e?.preventDefault?.();
    if (!name.trim()) return;
    setBusy(true);
    try {
      await onConfirm(name.trim());
      onOpenChange(false);
    } catch (err) {
      toast.error(err?.message || "Something went wrong");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="z-[80] sm:max-w-sm">
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            {description ? <DialogDescription>{description}</DialogDescription> : null}
          </DialogHeader>
          <div className="py-4">
            <Label className="text-xs text-zinc-600 dark:text-gray-300">Badge name</Label>
            <Input autoFocus value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="e.g. Dark gala, Partner summit" className="mt-1.5 h-10" />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !name.trim()}>
              {busy ? "Saving…" : confirmLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Badge tab: the saved badge, with a full-screen editor on top when editing. */
export default function EventBadgeDesigner({ event, workspaceId, onEventUpdated, defaultEditing = false }) {
  const saved = useMemo(() => editableDesign(event?.badge_design), [event?.badge_design]);
  const eventInfo = useBadgeContext(event, workspaceId);
  const [editing, setEditing] = useState(Boolean(defaultEditing));
  // Show what was just saved even before the event reloads.
  const [lastSaved, setLastSaved] = useState(null);
  useEffect(() => setLastSaved(null), [saved]);
  const current = lastSaved ?? saved;

  const templatesSWR = useSWR(workspaceId ? ["badge-templates", workspaceId] : null, () => listBadgeTemplates(workspaceId));
  const templates = Array.isArray(templatesSWR.data) ? templatesSWR.data : [];

  /** Store a design on the event. Throws when the server didn't keep it. */
  const applyDesign = async (design) => {
    const res = await apiClient.patch(`/v1/${workspaceId}/events/${event.id}/`, { badge_design: design });
    if (!res || typeof res !== "object" || !Object.prototype.hasOwnProperty.call(res, "badge_design")) {
      throw new Error(
        "The server didn't keep the badge design — it's running an older version. Restart the backend and try again.",
      );
    }
    const stored = editableDesign(res.badge_design);
    setLastSaved(stored);
    onEventUpdated?.();
    return stored;
  };

  const saveTemplate = async (name, design) => {
    const tpl = await createBadgeTemplate(workspaceId, name, design);
    await templatesSWR.mutate();
    toast.success(`Saved “${tpl?.name || name}” to My badges`);
    return tpl;
  };

  return (
    <>
      <SavedBadgeShowcase
        event={event}
        workspaceId={workspaceId}
        saved={current}
        eventInfo={eventInfo}
        onEdit={() => setEditing(true)}
        applyDesign={applyDesign}
        templates={templates}
        templatesLoading={!templatesSWR.data && !templatesSWR.error && Boolean(workspaceId)}
        onSaveTemplate={saveTemplate}
        onRenameTemplate={async (tpl, name) => {
          await renameBadgeTemplate(workspaceId, tpl.id, name);
          await templatesSWR.mutate();
          toast.success("Badge renamed");
        }}
        onDeleteTemplate={async (tpl) => {
          await deleteBadgeTemplate(workspaceId, tpl.id);
          await templatesSWR.mutate();
          toast.success(`Removed “${tpl.name}” from My badges`);
        }}
      />
      {editing ? (
        <BadgeEditor
          event={event}
          workspaceId={workspaceId}
          saved={current}
          eventInfo={eventInfo}
          onClose={() => setEditing(false)}
          applyDesign={applyDesign}
          onSaveTemplate={saveTemplate}
        />
      ) : null}
    </>
  );
}

/** Full-screen editor. Only the draft is shown here; the saved badge lives on the Badge tab. */
function BadgeEditor({ event, workspaceId, saved, eventInfo, onClose, applyDesign, onSaveTemplate }) {
  const [design, setDesign] = useState(saved);
  const [naming, setNaming] = useState(false);
  const [role, setRole] = useState("attendee");
  const [view, setView] = useState("digital");
  const [saving, setSaving] = useState(false);
  const [printing, setPrinting] = useState(false);

  const dirty = !sameDesign(design, saved);

  const set = (path, value) => {
    setDesign((prev) => {
      const next = cleanDesign(prev);
      const keys = path.split(".");
      let node = next;
      for (const k of keys.slice(0, -1)) {
        if (!node[k] || typeof node[k] !== "object") node[k] = {};
        node = node[k];
      }
      const last = keys[keys.length - 1];
      if (value === "" || value == null) delete node[last];
      else node[last] = value;
      return next;
    });
  };

  const roleLabel = BADGE_ROLES.find((r) => r.id === role)?.label || "Attendee";
  const samplePass = useMemo(() => sampleBadgePass(eventInfo, role, roleLabel), [eventInfo, role, roleLabel]);
  const printSize = design.print?.size || DEFAULT_PRINT_SIZE;
  const resolved = resolveBadgeDesign(samplePass, design);
  const warnings = badgeContrastWarnings(resolved);
  const headerStyle = resolved.headerStyle;

  const close = () => {
    if (dirty && !window.confirm("Discard your unsaved badge changes?")) return;
    onClose();
  };

  // Esc closes; the page behind doesn't scroll while the editor is open.
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const printTest = async () => {
    setPrinting(true);
    try {
      await printBadges([samplePass], printSize, design);
    } finally {
      setPrinting(false);
    }
  };

  const save = async () => {
    try {
      setSaving(true);
      await applyDesign(design);
      toast.success("Badge design saved");
      onClose();
    } catch (e) {
      toast.error(e?.message || "Could not save the badge design");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-zinc-50" role="dialog" aria-modal="true" aria-label="Edit attendee badge">
      {/* Top bar */}
      <div className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-zinc-200 bg-white px-4 dark:border-border">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={close}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:text-gray-400 dark:hover:bg-muted dark:hover:text-gray-100"
            aria-label="Close editor"
          >
            <X className="h-4 w-4" />
          </button>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-zinc-900 dark:text-gray-100">Edit badge</p>
            <p className="truncate text-[11px] text-zinc-500 dark:text-gray-400">{event?.name}</p>
          </div>
          {dirty ? (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">Unsaved changes</span>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          <Button type="button" variant="ghost" size="sm" className="h-9" onClick={() => setNaming(true)}>
            <BookmarkPlus className="mr-1.5 h-3.5 w-3.5" />
            Save to My badges
          </Button>
          <TemplateNameDialog
            open={naming}
            onOpenChange={setNaming}
            title="Save to My badges"
            description="Keep this design so you can use it again on any event."
            initialName={event?.name ? `${event.name} badge` : ""}
            confirmLabel="Save badge"
            onConfirm={(name) => onSaveTemplate(name, design)}
          />
          <Button type="button" variant="ghost" size="sm" className="h-9" onClick={printTest} disabled={printing}>
            <Printer className="mr-1.5 h-3.5 w-3.5" />
            {printing ? "Preparing…" : "Print test"}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9"
            disabled={saving || !Object.keys(design).length}
            onClick={() => setDesign({})}
          >
            <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
            Reset to default
          </Button>
          <Button type="button" size="sm" className="h-9" disabled={saving || !dirty} onClick={save}>
            {saving ? "Saving…" : (
              <>
                <Check className="mr-1.5 h-3.5 w-3.5" /> Save badge
              </>
            )}
          </Button>
        </div>
      </div>

      <div className="grid min-h-0 flex-1 lg:grid-cols-[minmax(0,1fr)_400px]">
        {/* Draft preview */}
        <div className="relative flex min-h-0 flex-col items-center gap-5 overflow-y-auto bg-[radial-gradient(circle_at_1px_1px,#e4e4e7_1px,transparent_0)] bg-[length:18px_18px] px-6 py-6">
          <ViewToggle value={view} onChange={setView} />
          <div className="w-full max-w-[420px]">
            {view === "digital" ? (
              <EventBadge pass={samplePass} design={design} backdrop="#fafafa" />
            ) : (
              <div className="flex flex-col items-center gap-4 py-4">
                <div className="flex flex-wrap justify-center gap-1.5">
                  {BADGE_PRINT_SIZES.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => set("print.size", s.id === DEFAULT_PRINT_SIZE ? "" : s.id)}
                      className={cn(
                        "rounded-lg border bg-white px-2.5 py-1 text-left transition-colors",
                        printSize === s.id ? "border-orange-400 ring-1 ring-orange-400/30" : "border-zinc-200 hover:border-zinc-300 dark:border-border",
                      )}
                      title={s.hint}
                    >
                      <span className="block text-xs font-semibold text-zinc-900 dark:text-gray-100">{s.label}</span>
                    </button>
                  ))}
                </div>
                <PrintBadgePreview pass={samplePass} sizeId={printSize} design={design} maxWidth={380} />
                <p className="max-w-xs text-center text-[11px] text-zinc-500 dark:text-gray-400">
                  The size staff print at check-in. They can still change it on the Attendance tab.
                </p>
              </div>
            )}
          </div>
          <RoleChips role={role} setRole={setRole} design={design} />
          {warnings.length ? (
            <div className="max-w-sm space-y-1 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              {warnings.map((w) => (
                <p key={w} className="flex items-start gap-1.5">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {w}
                </p>
              ))}
            </div>
          ) : null}
        </div>

        {/* Controls */}
        <div className="min-h-0 overflow-y-auto border-t border-zinc-200 bg-white lg:border-l lg:border-t-0 dark:border-border">
          <Section title="Style">
            <div className="grid grid-cols-2 gap-2">
              {BADGE_PRESETS.map((p) => {
                const active = resolved.preset === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => set("preset", p.id === "ticket" ? "" : p.id)}
                    className={cn(
                      "rounded-xl border p-2 text-left transition-all",
                      active ? "border-orange-400 ring-2 ring-orange-400/25" : "border-zinc-200 hover:border-zinc-300 dark:border-border",
                    )}
                  >
                    <PresetSwatch id={p.id} accent={resolved.accent} />
                    <p className="mt-2 text-[13px] font-semibold text-zinc-900 dark:text-gray-100">{p.label}</p>
                    <p className="text-[11px] leading-snug text-zinc-500 dark:text-gray-400">{p.description}</p>
                  </button>
                );
              })}
            </div>
          </Section>

          <Section title="Colours" description="Leave on Auto to follow the style and your landing page colour.">
            <ColorField label="Main colour" value={design.accent} placeholder={resolved.accent} onChange={(v) => set("accent", v)} />
            <div className="grid grid-cols-2 gap-3">
              <ColorField label="Header" value={design.header?.color} placeholder={resolved.headerColor} onChange={(v) => set("header.color", v)} />
              <ColorField label="Header text" value={design.header?.ink} placeholder={/^#/.test(resolved.headerInk) ? resolved.headerInk : ""} onChange={(v) => set("header.ink", v)} />
              <ColorField label="Body" value={design.body?.color} placeholder={resolved.bodyColor} onChange={(v) => set("body.color", v)} />
              <ColorField label="Body text" value={design.body?.ink} placeholder={/^#/.test(resolved.bodyInk) ? resolved.bodyInk : ""} onChange={(v) => set("body.ink", v)} />
            </div>
          </Section>

          <Section title="Header">
            <div className="grid grid-cols-3 gap-1 rounded-lg bg-zinc-100 p-1 dark:bg-muted">
              {[
                { id: "pattern", label: "Engraved" },
                { id: "solid", label: "Solid" },
                { id: "image", label: "Image" },
              ].map((o) => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => set("header.style", o.id)}
                  className={cn(
                    "rounded-md px-2 py-1.5 text-xs font-semibold transition-colors",
                    headerStyle === o.id ? "bg-white text-zinc-900 shadow-sm dark:text-gray-100" : "text-zinc-500 hover:text-zinc-800 dark:text-gray-400 dark:hover:text-gray-200",
                  )}
                >
                  {o.label}
                </button>
              ))}
            </div>
            {headerStyle === "image" ? (
              <>
                <LandingImageField
                  label="Header image"
                  value={str(design.header?.image_url)}
                  onChange={(url) => set("header.image_url", url)}
                  workspaceId={workspaceId}
                  landingPageId={event?.id}
                />
                <p className="text-[11px] text-zinc-500 dark:text-gray-400">Without an image, the event cover photo is used.</p>
              </>
            ) : null}
          </Section>

          <Section title="Fonts">
            <FontSelect label="Event name & labels" value={design.fonts?.heading} onChange={(v) => set("fonts.heading", v)} />
            <FontSelect label="Attendee name" value={design.fonts?.name} onChange={(v) => set("fonts.name", v)} />
          </Section>

          <Section title="Text">
            <div className="space-y-1.5">
              <Label className="text-xs text-zinc-600 dark:text-gray-300">Top line</Label>
              <Input
                value={str(design.texts?.organizer)}
                maxLength={40}
                onChange={(e) => set("texts.organizer", e.target.value)}
                placeholder={samplePass.event.organizer_name || "Official event pass"}
                className="h-9"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs text-zinc-600 dark:text-gray-300">Corner tag</Label>
                <Input value={str(design.texts?.admit)} maxLength={20} onChange={(e) => set("texts.admit", e.target.value)} placeholder={BADGE_TEXT_DEFAULTS.admit} className="h-9" />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs text-zinc-600 dark:text-gray-300">Under the QR</Label>
                <Input value={str(design.texts?.scan)} maxLength={24} onChange={(e) => set("texts.scan", e.target.value)} placeholder={BADGE_TEXT_DEFAULTS.scan} className="h-9" />
              </div>
            </div>
          </Section>

          <Section title="Roles" description="The coloured band at the bottom. Rename a role or give it your own colour.">
            <div className="space-y-2">
              {BADGE_ROLES.map((r) => (
                <div key={r.id} className="grid grid-cols-[1fr_auto] items-center gap-2">
                  <Input
                    value={str(design.roles?.[r.id]?.label)}
                    maxLength={18}
                    onChange={(e) => set(`roles.${r.id}.label`, e.target.value)}
                    onFocus={() => setRole(r.id)}
                    placeholder={r.label}
                    className="h-9"
                  />
                  <label
                    className="relative h-9 w-9 cursor-pointer overflow-hidden rounded-lg ring-1 ring-zinc-200 dark:ring-border"
                    style={{ background: resolveBadgeDesign(samplePass, design).role(r.id, r.label).bg }}
                    title={`${r.label} colour`}
                  >
                    <input
                      type="color"
                      value={str(design.roles?.[r.id]?.color) || "#4f46e5"}
                      onChange={(e) => {
                        setRole(r.id);
                        set(`roles.${r.id}.color`, e.target.value);
                      }}
                      className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                    />
                  </label>
                </div>
              ))}
            </div>
          </Section>

          <Section title="Printing" description="Paper size staff print at check-in. They can still switch it on the Attendance tab.">
            <div className="grid grid-cols-2 gap-1.5">
              {BADGE_PRINT_SIZES.map((sz) => (
                <button
                  key={sz.id}
                  type="button"
                  onClick={() => {
                    set("print.size", sz.id === DEFAULT_PRINT_SIZE ? "" : sz.id);
                    setView("print");
                  }}
                  className={cn(
                    "rounded-lg border px-2.5 py-1.5 text-left transition-colors",
                    printSize === sz.id ? "border-orange-400 bg-orange-50 ring-1 ring-orange-400/30 dark:bg-orange-500/10" : "border-zinc-200 hover:border-zinc-300 dark:border-border",
                  )}
                >
                  <span className="block text-xs font-semibold text-zinc-900 dark:text-gray-100">{sz.label}</span>
                  <span className="block truncate text-[10.5px] text-zinc-500 dark:text-gray-400">{sz.hint}</span>
                </button>
              ))}
            </div>
          </Section>

          <Section title="Show on badge">
            <div className="space-y-2.5">
              {BADGE_SHOW_OPTIONS.map((o) => (
                <label key={o.id} className="flex items-center justify-between gap-3 text-sm text-zinc-700 dark:text-gray-300">
                  {o.label}
                  <Switch
                    checked={resolved.show[o.id]}
                    onCheckedChange={(v) => set(`show.${o.id}`, v)}
                  />
                </label>
              ))}
            </div>
          </Section>
        </div>
      </div>
    </div>
  );
}
