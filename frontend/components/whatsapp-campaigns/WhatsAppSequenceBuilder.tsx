import React, { useEffect, useState } from "react";
import useSWR from "swr";
import {
  Clock,
  AlertTriangle,
  Play,
  MessageSquare,
  Lock,
  CheckCircle2,
  ExternalLink,
  QrCode,
  Sparkles,
  Smartphone,
  ShieldCheck,
} from "lucide-react";
import { FaWhatsapp } from "react-icons/fa6";
import { apiClient } from "@/lib/apiClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import toast from "react-hot-toast";

export const WHATSAPP_TEMPLATES = {
  registration_confirmation: {
    label: "Registration Confirmation",
    header: "🎉 Registration Confirmed!",
    body: "Hi {{first_name}}, your registration for {{event_name}} is confirmed.\n📅 {{event_date}}\n📍 {{venue}}\nYour event pass is attached. Please show this QR code at the venue for check-in.",
    buttons: ["Visit website"],
    media: "QR code image attached",
    approved: true,
  },
  pre_event_reminder: {
    label: "Pre-Event Reminder",
    header: "Reminder: {{event_name}}",
    body: "Hi {{first_name}}, your event is coming up.\n📅 {{event_date}}\n📍 {{venue}}\n🕒 {{event_time}}\nView the agenda and add the event to your calendar using the links below.",
    buttons: ["View Agenda", "Add to Calendar"],
    media: null,
    approved: true,
  },
  post_event_thank_you: {
    label: "Post-Event Thank You",
    header: "Thank You for Joining {{event_name}}",
    body: "Hi {{first_name}}, thank you for attending {{event_name}}.\nWe'd love to hear your feedback and help you revisit the sessions you attended.",
    buttons: ["Share Feedback", "View Recordings"],
    media: null,
    approved: true,
  },
  event_invitation: {
    label: "Event Invitation & RSVP",
    header: "You're Invited: {{event_name}}",
    body: "Hi {{first_name}},\nYou're invited to {{event_name}}.\n📅 {{event_date}}\n📍 {{venue}}\nPlease confirm your attendance below.",
    buttons: ["Accept", "Decline"],
    media: null,
    approved: true,
  },
};

/** Template types Meta has not approved yet — these block campaign activation. */
export const UNAPPROVED_TEMPLATE_TYPES = Object.entries(WHATSAPP_TEMPLATES)
  .filter(([, def]) => !def.approved)
  .map(([value]) => value);

function Connector() {
  return <div className="mx-auto h-5 w-px bg-slate-300 dark:bg-slate-700" aria-hidden />;
}

const DELAY_ANCHOR_LABELS: Record<string, string> = {
  previous_step: "after the previous message",
  before_event_start: "before event start",
  after_event_end: "after event end",
};

function anchorLabel(anchor?: string) {
  return DELAY_ANCHOR_LABELS[anchor || ""] || DELAY_ANCHOR_LABELS.previous_step;
}

function waitSummary(step: any) {
  const d = step.delay_days || 0;
  const h = step.delay_hours || 0;
  const m = step.delay_minutes || 0;
  const anchor = step.delay_anchor || "previous_step";
  if (d === 0 && h === 0 && m === 0) {
    return anchor === "previous_step" ? "Immediately" : `At ${anchorLabel(anchor)}`;
  }
  return `${d}d ${h}h ${m}m ${anchorLabel(anchor)}`;
}

function waitAlreadyPassed(step: any, event: any): boolean {
  if ((step?.delay_anchor || "previous_step") !== "before_event_start") return false;

  const start = event?.start_datetime ? new Date(event.start_datetime) : null;
  if (!start || Number.isNaN(start.getTime())) return false;

  const minutes =
    (Number(step.delay_days) || 0) * 24 * 60 +
    (Number(step.delay_hours) || 0) * 60 +
    (Number(step.delay_minutes) || 0);

  return start.getTime() - minutes * 60_000 < Date.now();
}

const IMMEDIATE_TEMPLATES = ["event_invitation", "registration_confirmation"];

function WaitPassedNote() {
  return (
    <p className="flex items-start gap-1 rounded-md bg-amber-50 p-1.5 text-[10px] font-medium text-amber-700 dark:bg-amber-950/40 dark:text-amber-400">
      <AlertTriangle className="mt-px h-3 w-3 shrink-0 text-amber-600" aria-hidden />
      <span>This moment has already passed — the step will be skipped.</span>
    </p>
  );
}

function WaitNode({
  step,
  index,
  canManage,
  event,
  onSaveDelay,
}: {
  step: any;
  index: number;
  canManage: boolean;
  event?: any;
  onSaveDelay: (stepId: string, patch: any) => Promise<void> | void;
}) {
  const [days, setDays] = useState<any>(Number(step.delay_days) || 0);
  const [hours, setHours] = useState<any>(Number(step.delay_hours) || 0);
  const [minutes, setMinutes] = useState<any>(Number(step.delay_minutes) || 0);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDays(Number(step.delay_days) || 0);
    setHours(Number(step.delay_hours) || 0);
    setMinutes(Number(step.delay_minutes) || 0);
  }, [step.id, step.delay_days, step.delay_hours, step.delay_minutes]);

  const label =
    index === 0 ? "Wait after start" : `Wait before WhatsApp ${step.step_order}`;

  const commit = async () => {
    const next = {
      delay_days: Math.max(0, parseInt(days, 10) || 0),
      delay_hours: Math.max(0, parseInt(hours, 10) || 0),
      delay_minutes: Math.max(0, parseInt(minutes, 10) || 0),
    };
    setDays(next.delay_days);
    setHours(next.delay_hours);
    setMinutes(next.delay_minutes);
    if (
      next.delay_days === (Number(step.delay_days) || 0) &&
      next.delay_hours === (Number(step.delay_hours) || 0) &&
      next.delay_minutes === (Number(step.delay_minutes) || 0)
    ) {
      return;
    }
    setSaving(true);
    try {
      await onSaveDelay(step.id, next);
    } finally {
      setSaving(false);
    }
  };

  const editable = canManage && !IMMEDIATE_TEMPLATES.includes(step.template_type);
  const anchor = step.delay_anchor || "previous_step";
  const passed = waitAlreadyPassed(
    { ...step, delay_days: days, delay_hours: hours, delay_minutes: minutes },
    event,
  );

  return (
    <div className="rounded-xl border border-border/70 bg-card p-3 shadow-xs transition-all hover:border-border">
      <div className="flex items-start gap-2.5">
        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-sky-500/10 text-sky-600 dark:text-sky-400 mt-0.5">
          <Clock className="h-3.5 w-3.5" />
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</p>
          {editable ? (
            <>
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  ["Wait days", days, setDays, "d"],
                  ["Wait hours", hours, setHours, "h"],
                  ["Wait minutes", minutes, setMinutes, "m"],
                ].map(([aria, value, setValue, unit]: any) => (
                  <React.Fragment key={unit}>
                    <div className="flex items-center rounded-lg border border-border/80 bg-background px-1 shadow-2xs focus-within:border-emerald-500 focus-within:ring-2 focus-within:ring-emerald-500/20">
                      <Input
                        type="number"
                        min={0}
                        className="h-7 w-10 border-0 bg-transparent p-0 text-center text-xs font-semibold shadow-none focus-visible:ring-0"
                        value={value}
                        disabled={saving}
                        onChange={(e) => setValue(e.target.value)}
                        onBlur={commit}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") e.currentTarget.blur();
                        }}
                        aria-label={aria}
                      />
                      <span className="pr-1 text-[10px] font-bold text-muted-foreground">
                        {unit}
                      </span>
                    </div>
                  </React.Fragment>
                ))}
              </div>
              {anchor !== "previous_step" && (
                <div className="inline-flex items-center gap-1 rounded-md bg-sky-500/10 px-2 py-0.5 text-[10px] font-semibold text-sky-700 dark:text-sky-400">
                  <span>{anchorLabel(anchor)}</span>
                </div>
              )}
              {passed && <WaitPassedNote />}
            </>
          ) : (
            <>
              <p className="text-xs font-semibold text-foreground">{waitSummary(step)}</p>
              {passed && <WaitPassedNote />}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function startBadge(triggerType: string) {
  if (triggerType === "form_submitted") return "Auto";
  return "Manual";
}

export function WhatsAppSequenceBuilder({
  campaign,
  workspaceId,
  canManage,
  event,
  onOpenAudience,
}: {
  campaign: any;
  workspaceId: string;
  canManage: boolean;
  event?: any;
  onOpenAudience?: () => void;
}) {
  const [selectedStepId, setSelectedStepId] = useState<string | null>(null);
  const [panelMode, setPanelMode] = useState<"start" | "whatsapp" | null>("start");

  const { data: stepsData, mutate } = useSWR(
    campaign?.id ? `/v1/${workspaceId}/whatsapp-campaigns/${campaign.id}/steps/` : null,
    (url) => apiClient.fetch(url),
  );

  const steps = stepsData?.results || stepsData || [];

  const invitationStepOrder = steps.find((s: any) => s.template_type === "event_invitation")?.step_order;
  const TRIGGER_LABELS: Record<string, string> = {
    form_submitted: "Registration form submitted",
    rsvp_accepted: "RSVP Accepted",
    manual_enrollment: "People you enrol manually",
    event_scheduled: "Event scheduled",
  };
  const triggerLabel = TRIGGER_LABELS[campaign?.trigger_type] ?? "Configured on Audience";

  const handleUpdateStep = async (stepId: string, patch: any) => {
    try {
      const newSteps = steps.map((s: any) => (s.id === stepId ? { ...s, ...patch } : s));
      mutate(newSteps, false);
      await apiClient.patch(`/v1/${workspaceId}/whatsapp-campaigns/${campaign.id}/steps/${stepId}/`, patch);
      mutate();
    } catch (err: any) {
      toast.error(err.message || "Failed to update step");
      mutate();
    }
  };

  const selectedStep = steps.find((s: any) => s.id === selectedStepId);
  const selectedTemplateDef = selectedStep
    ? WHATSAPP_TEMPLATES[selectedStep.template_type as keyof typeof WHATSAPP_TEMPLATES]
    : null;
  const startSelected = panelMode === "start" && !selectedStepId;
  const sorted = [...steps].sort((a, b) => a.step_order - b.step_order);

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_520px]">
      {/* LEFT: the flow on a dotted canvas, lemlist-style */}
      <div
        className="min-h-[calc(100vh-240px)] rounded-2xl border border-border/80 bg-slate-50/60 p-6 dark:bg-slate-950/40"
        style={{ backgroundImage: "radial-gradient(#cbd5e1 1px, transparent 1px)", backgroundSize: "20px 20px" }}
      >
        <div className="space-y-0">
          <div className="mx-auto mb-4 flex w-[340px] items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-foreground">Sequence Flow</h2>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                Waits and automated WhatsApp steps.
              </p>
            </div>
            <div className="flex h-6 w-6 items-center justify-center rounded-md bg-emerald-500/10 text-emerald-600">
              <Sparkles className="h-3.5 w-3.5" />
            </div>
          </div>

          <div className="mx-auto flex w-[340px] flex-col items-stretch">
            <button
              type="button"
              onClick={() => {
                setSelectedStepId(null);
                setPanelMode("start");
              }}
              className={cn(
                "rounded-xl border bg-white p-3.5 text-left shadow-sm transition-all dark:bg-card",
                "hover:border-emerald-500/40 hover:shadow-xs",
                startSelected
                  ? "border-emerald-500 ring-2 ring-emerald-500/20 bg-emerald-500/5 shadow-xs"
                  : "border-border/80",
              )}
            >
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500 text-white shadow-xs">
                  <Play className="h-4 w-4 fill-white" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1">
                    <p className="text-xs font-bold text-foreground">Start</p>
                    <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                      {startBadge(campaign?.trigger_type)}
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground truncate font-medium mt-0.5">
                    {triggerLabel}
                  </p>
                </div>
              </div>
            </button>

            {sorted.map((step: any, index: number) => {
              const isGated = invitationStepOrder && step.step_order > invitationStepOrder;
              const isSelected = selectedStepId === step.id && panelMode === "whatsapp";
              const templateData = WHATSAPP_TEMPLATES[step.template_type as keyof typeof WHATSAPP_TEMPLATES];

              return (
                <React.Fragment key={step.id}>
                  <Connector />

                  {isGated && index === invitationStepOrder ? (
                    <div className="rounded-xl border bg-amber-50/70 border-amber-200/80 p-3 dark:bg-amber-950/30 dark:border-amber-900">
                      <div className="flex items-start gap-2.5">
                        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-700 mt-0.5">
                          <Clock className="h-3.5 w-3.5" />
                        </div>
                        <div className="min-w-0 flex-1 space-y-1">
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-amber-700/90">
                            Wait before WhatsApp {step.step_order}
                          </p>
                          <p className="text-xs font-medium text-amber-800 dark:text-amber-300">
                            Waits until RSVP accepted
                          </p>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <WaitNode
                      step={step}
                      index={index}
                      canManage={canManage}
                      event={event}
                      onSaveDelay={handleUpdateStep}
                    />
                  )}

                  <Connector />

                  <div
                    className={cn(
                      "rounded-xl border bg-white p-3.5 shadow-sm transition-all dark:bg-card",
                      "hover:border-emerald-500/40 hover:shadow-xs",
                      isSelected
                        ? "border-emerald-500 ring-2 ring-emerald-500/20 bg-emerald-500/5 shadow-xs"
                        : "border-border/80",
                      !step.is_enabled && "opacity-60",
                    )}
                  >
                    <button
                      type="button"
                      className="w-full text-left"
                      onClick={() => {
                        setSelectedStepId(step.id);
                        setPanelMode("whatsapp");
                      }}
                    >
                      <div className="flex items-start gap-3">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#25D366]/15 text-[#25D366] border border-[#25D366]/30 shadow-2xs">
                          <FaWhatsapp className="h-4.5 w-4.5" />
                        </div>
                        <div className="min-w-0 flex-1 relative pr-4">
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                              WhatsApp {step.step_order}
                            </span>
                            {templateData?.approved ? (
                              <span className="flex items-center gap-0.5 text-[10px] font-semibold text-emerald-600">
                                <CheckCircle2 className="h-3 w-3" />
                              </span>
                            ) : (
                              <AlertTriangle className="h-3 w-3 text-amber-500" />
                            )}
                          </div>
                          <p className="text-xs font-semibold text-foreground truncate mt-0.5">
                            {templateData?.label || step.template_type}
                          </p>
                        </div>
                      </div>
                    </button>
                  </div>
                </React.Fragment>
              );
            })}

            {sorted.length === 0 && (
              <p className="text-center text-[11px] text-muted-foreground pt-3">
                This campaign has no steps yet.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* RIGHT PANEL: Step Detail & Preview */}
      <div className="min-h-[460px] rounded-2xl border border-border/80 bg-card p-5 shadow-xs sm:p-6 lg:sticky lg:top-4">
        {panelMode === "start" ? (
          <div className="space-y-5 max-w-xl">
            <div className="flex items-center gap-3 pb-3 border-b border-border/60">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600">
                <Play className="h-5 w-5 fill-emerald-600" />
              </div>
              <div>
                <h3 className="text-base font-bold text-foreground">Start</h3>
                <p className="text-xs text-muted-foreground">
                  People join according to your Audience settings. Edit WhatsApp steps in this
                  tab; change who joins on the Audience tab.
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-border/80 bg-muted/30 p-4 space-y-3">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  Trigger Type
                </span>
                <p className="text-sm font-semibold text-foreground mt-0.5">{triggerLabel || "Not configured"}</p>
              </div>

              {onOpenAudience ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="rounded-xl text-xs font-semibold border-border hover:bg-background"
                  onClick={onOpenAudience}
                >
                  Edit audience
                </Button>
              ) : null}
            </div>
          </div>
        ) : !selectedStep ? (
          <div className="flex h-full min-h-[350px] flex-col items-center justify-center text-muted-foreground p-8 text-center">
            <Smartphone className="h-10 w-10 text-muted-foreground/40 mb-3" />
            <p className="text-sm font-medium">Select a step on the left to view details and message preview</p>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-border/60">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#25D366] text-white shadow-md shadow-[#25D366]/20">
                  <FaWhatsapp className="h-5 w-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-bold text-foreground">
                      WhatsApp {selectedStep.step_order}
                    </h3>
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-400">
                      <ShieldCheck className="h-3 w-3" /> Meta Approved
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Configure when to send and view the message preview.
                  </p>
                </div>
              </div>
            </div>

            {!selectedTemplateDef?.approved && (
              <div className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-xs font-medium text-amber-800 border border-amber-200">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                <span>Not yet approved by Meta. Campaign cannot send this step.</span>
              </div>
            )}

            <div className="grid items-start gap-6">
              {/* Configuration Column */}
              <div className="space-y-5">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Template
                  </label>
                  <div className="flex h-10 items-center rounded-xl border border-border/80 bg-muted/40 px-3.5 text-xs font-medium text-foreground">
                    {selectedTemplateDef?.label || selectedStep.template_type}
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    When to send
                  </label>

                  {IMMEDIATE_TEMPLATES.includes(selectedStep.template_type) ? (
                    <div className="rounded-xl bg-muted/40 border border-border/80 p-3.5 text-xs text-muted-foreground leading-relaxed">
                      {selectedStep.wait_for_condition === "rsvp_accepted"
                        ? "Sends immediately after the person accepts the RSVP."
                        : "Sends immediately when the person is enrolled."}
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      <div className="rounded-xl border border-border/80 bg-muted/40 px-3.5 py-3 text-xs font-semibold text-foreground">
                        {waitSummary(selectedStep)}
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        Edit this in the flow on the left.
                      </p>

                      {(selectedStep.delay_anchor === "before_event_start" ||
                        selectedStep.delay_anchor === "after_event_end") && (
                        <p className="text-[11px] text-muted-foreground">
                          Set the event&apos;s date for this to be exact — without
                          one it falls back to counting from the previous message.
                        </p>
                      )}

                      {waitAlreadyPassed(selectedStep, event) && (
                        <div className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 ring-1 ring-inset ring-amber-600/20">
                          <AlertTriangle
                            className="mt-0.5 h-4 w-4 shrink-0 text-amber-600"
                            aria-hidden
                          />
                          <p className="text-xs leading-relaxed text-amber-800">
                            This moment has already passed. Anyone enrolling from
                            now on skips this step entirely — it is not sent
                            late — and the sequence carries on to the next one.
                            Shorten the wait to bring it back inside the window.
                          </p>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex items-start gap-2.5 rounded-xl border border-border/80 bg-muted/30 p-3.5">
                  <Lock
                    className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground"
                    aria-hidden
                  />
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    These templates are approved by Meta, so they can&apos;t be
                    changed or removed. You can still edit when each one is sent.
                  </p>
                </div>
              </div>

              {/* Preview Column: WhatsApp Smartphone Simulator */}
              <div className="space-y-2">
                <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Message Preview
                </label>
                <div className="overflow-hidden rounded-2xl border border-border/80 bg-[#121b22]/5 shadow-sm">
                  {/* WhatsApp chat top bar */}
                  <div className="flex items-center justify-between bg-[#008069] px-4 py-2.5 text-white">
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-8 w-8 items-center justify-center rounded-full bg-white/20 text-xs font-bold text-white">
                        <FaWhatsapp className="h-4.5 w-4.5" />
                      </div>
                      <div>
                        <div className="flex items-center gap-1">
                          <span className="text-xs font-bold">Mathiverse Events</span>
                          <CheckCircle2 className="h-3 w-3 text-emerald-200" />
                        </div>
                        <span className="text-[9px] text-emerald-100">Official Business</span>
                      </div>
                    </div>
                  </div>

                  {/* Chat wallpaper background */}
                  <div className="min-h-[300px] p-4 flex flex-col items-center justify-center bg-[#efeae2] dark:bg-[#0b141a]">
                    {selectedTemplateDef ? (
                      <div className="w-full max-w-[280px] rounded-2xl bg-white dark:bg-[#1f2c34] shadow-md overflow-hidden text-[13px] leading-snug">
                        <div className="p-3.5 space-y-2">
                          {selectedTemplateDef.media && (
                            <div className="w-full rounded-xl bg-gradient-to-br from-emerald-500/10 to-emerald-500/5 p-3 flex flex-col items-center justify-center text-emerald-700 dark:text-emerald-400 text-xs border border-emerald-500/20 font-medium">
                              <QrCode className="h-10 w-10 mb-1 text-emerald-600" />
                              <span>{selectedTemplateDef.media}</span>
                            </div>
                          )}

                          {selectedTemplateDef.header && (
                            <div className="font-bold text-gray-900 dark:text-white">
                              {selectedTemplateDef.header}
                            </div>
                          )}

                          <div className="text-gray-800 dark:text-gray-200 whitespace-pre-wrap text-xs leading-relaxed">
                            {selectedTemplateDef.body}
                          </div>

                          <div className="flex items-center justify-end gap-1 pt-1 text-[10px] text-gray-400">
                            <span>10:30 AM</span>
                            <span className="text-[#53bdeb] font-bold">✓✓</span>
                          </div>
                        </div>

                        {selectedTemplateDef.buttons.length > 0 && (
                          <div className="border-t border-gray-100 dark:border-gray-700/60 bg-white dark:bg-[#1f2c34] divide-y divide-gray-100 dark:divide-gray-700/60">
                            {selectedTemplateDef.buttons.map((btn, i) => (
                              <div
                                key={i}
                                className="flex items-center justify-center gap-1.5 py-2.5 text-center text-[#00a884] font-semibold text-xs cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
                              >
                                <span>{btn}</span>
                                <ExternalLink className="h-3 w-3" />
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="text-xs text-muted-foreground">No preview available</div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
