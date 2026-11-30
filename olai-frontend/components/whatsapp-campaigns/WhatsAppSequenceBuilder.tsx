import React, { useEffect, useState } from "react";
import useSWR, { mutate as globalMutate } from "swr";
import { Clock, AlertTriangle, Play, MessageSquare, Lock } from "lucide-react";
import toast from "react-hot-toast";
import { apiClient } from "@/lib/apiClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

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
  }
};

/** Template types Meta has not approved yet — these block campaign activation. */
export const UNAPPROVED_TEMPLATE_TYPES = Object.entries(WHATSAPP_TEMPLATES)
  .filter(([, def]) => !def.approved)
  .map(([value]) => value);

function Connector() {
  return (
    <div className="flex justify-center py-1" aria-hidden>
      <div className="w-px h-5 bg-border" />
    </div>
  );
}

/**
 * What a step's delay counts from. Fixed per template on the server
 * (WhatsAppCampaignStep.TEMPLATE_ANCHORS), so this only ever reads it back —
 * a reminder counts down to the event, a thank-you counts up from its end.
 */
const DELAY_ANCHOR_LABELS: Record<string, string> = {
  previous_step: "after the previous message",
  before_event_start: "before event start",
  after_event_end: "after event end",
};

function anchorLabel(anchor?: string) {
  return DELAY_ANCHOR_LABELS[anchor || ""] || DELAY_ANCHOR_LABELS.previous_step;
}

/** Human summary of a step's timing, e.g. "1d 0h 0m before event start". */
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

/**
 * True when a "before event start" wait has already gone by.
 *
 * Mirrors step_window_missed on the server (apps/whatsapp/utils.py). Only a
 * before_event_start step can miss its moment — a thank-you is still a
 * thank-you late — and the server compares the moment against the time the
 * sequence reaches the step. For anybody enrolling from here on that is now,
 * which is what makes it worth saying while the number is being typed.
 *
 * Set "3 days before" on an event two days away and the step is not sent late,
 * it is skipped entirely. Nothing said so until you went looking in the logs.
 */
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

/**
 * Templates whose timing is not the organiser's to set. Both fire the moment
 * the person arrives — on enrolment, or on accepting the RSVP — so they get a
 * sentence rather than inputs, in the flow and in the detail panel alike.
 */
const IMMEDIATE_TEMPLATES = ['event_invitation', 'registration_confirmation'];

/** Amber, not red: the campaign still runs, this one step just never fires. */
function WaitPassedNote() {
  return (
    <p className="flex items-start gap-1 text-[10px] font-medium text-amber-700">
      <AlertTriangle className="mt-px h-3 w-3 shrink-0" aria-hidden />
      <span>This moment has already passed — the step will be skipped.</span>
    </p>
  );
}

/**
 * The wait before a step, editable in place.
 *
 * The flow used to state the wait and send you to the right-hand panel to
 * change it. That kept a single editing surface, but it also meant the number
 * you were reading was never the number you could touch. The email builder puts
 * its inputs in the flow itself (SequenceFlowCanvas's WaitNode) and this
 * matches it, down to commit-on-blur and Enter-to-blur.
 *
 * Minutes are kept, unlike the email version: WhatsApp steps store them and the
 * summary line has always shown them, so dropping the field would leave a value
 * that still counts with no way to see or change it.
 */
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

  // Tracks the step's own values, not just its id, so an edit made in the
  // detail panel is reflected here instead of leaving two disagreeing numbers.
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
  // Reads the boxes, not the saved step, so the warning appears as the number
  // is typed rather than after it has been committed.
  const passed = waitAlreadyPassed(
    { ...step, delay_days: days, delay_hours: hours, delay_minutes: minutes },
    event,
  );

  return (
    <div className="rounded-lg border bg-muted/40 p-2.5">
      <div className="flex items-start gap-2">
        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-sky-500/10 text-sky-700 dark:text-sky-400 mt-0.5">
          <Clock className="h-3.5 w-3.5" />
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          <p className="text-[10px] text-muted-foreground">{label}</p>
          {editable ? (
            <>
              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                {[
                  ["Wait days", days, setDays, "d"],
                  ["Wait hours", hours, setHours, "h"],
                  ["Wait minutes", minutes, setMinutes, "m"],
                ].map(([aria, value, setValue, unit]: any) => (
                  <React.Fragment key={unit}>
                    <Input
                      type="number"
                      min={0}
                      className="h-7 w-11 px-1 text-xs text-center"
                      value={value}
                      disabled={saving}
                      onChange={(e) => setValue(e.target.value)}
                      onBlur={commit}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") e.currentTarget.blur();
                      }}
                      aria-label={aria}
                    />
                    <span className="text-[10px] text-muted-foreground">
                      {unit}
                    </span>
                  </React.Fragment>
                ))}
              </div>
              {/* Only for the event-anchored steps. "after the previous
                  message" is what the label above already implies, but a
                  reminder counting down to the event is not, and getting that
                  wrong is how a reminder arrives after the event. */}
              {anchor !== "previous_step" && (
                <p className="text-[10px] font-medium text-sky-800 dark:text-sky-400">
                  {anchorLabel(anchor)}
                </p>
              )}
              {passed && <WaitPassedNote />}
            </>
          ) : (
            <>
              <p className="text-xs font-medium">{waitSummary(step)}</p>
              {passed && <WaitPassedNote />}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function startBadge(triggerType: string) {
  // 'rsvp_accepted' campaigns only enroll people added manually (see
  // manual_enroll_leads) — the automatic enroll-on-signal path was removed
  // because it re-invited people who'd already accepted a different invite.
  if (triggerType === 'form_submitted') return "Auto";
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
  /** The campaign's event, for checking a wait against its start date. Without
      it the warning simply stays quiet — it never guesses. */
  event?: any;
  /** Jump to the Audience tab. Omitted, the Start panel just states the
      trigger — same contract as the email builder's onOpenEntry. */
  onOpenAudience?: () => void;
}) {
  const [selectedStepId, setSelectedStepId] = useState<string | null>(null);
  const [panelMode, setPanelMode] = useState<'start' | 'whatsapp' | null>('start');

  const { data: stepsData, mutate } = useSWR(
    campaign?.id ? `/v1/${workspaceId}/whatsapp-campaigns/${campaign.id}/steps/` : null,
    (url) => apiClient.fetch(url)
  );

  const steps = stepsData?.results || stepsData || [];

  const invitationStepOrder = steps.find((s: any) => s.template_type === 'event_invitation')?.step_order;
  const TRIGGER_LABELS: Record<string, string> = {
    form_submitted: 'Registration form submitted',
    rsvp_accepted: 'RSVP Accepted',
    manual_enrollment: 'People you enrol manually',
    event_scheduled: 'Event scheduled',
  };
  // 'audience' and anything unrecognised fall back to the list-based wording.
  const triggerLabel = TRIGGER_LABELS[campaign?.trigger_type] ?? 'Configured on Audience';

  const handleUpdateStep = async (stepId: string, patch: any) => {
    try {
      const newSteps = steps.map((s: any) => s.id === stepId ? { ...s, ...patch } : s);
      mutate(newSteps, false);
      await apiClient.patch(`/v1/${workspaceId}/whatsapp-campaigns/${campaign.id}/steps/${stepId}/`, patch);
      mutate(); 
    } catch (err: any) {
      toast.error(err.message || "Failed to update step");
      mutate(); 
    }
  };

  const selectedStep = steps.find((s: any) => s.id === selectedStepId);
  const selectedTemplateDef = selectedStep ? WHATSAPP_TEMPLATES[selectedStep.template_type as keyof typeof WHATSAPP_TEMPLATES] : null;
  const startSelected = panelMode === "start" && !selectedStepId;
  const sorted = [...steps].sort((a, b) => a.step_order - b.step_order);

  // The delay draft that used to live here went with the detail panel's
  // inputs. WaitNode owns its own draft now, one per step, so there is nothing
  // left for the parent to hold — and no second copy to fall out of step.

  return (
    <div className="mx-auto grid max-w-6xl gap-4 lg:grid-cols-[260px_minmax(0,1fr)] xl:grid-cols-[280px_minmax(0,1fr)] items-start">
      {/* LEFT PANEL: Vertical Flow */}
      <div className="rounded-xl border border-border bg-white p-3 sm:p-4 lg:sticky lg:top-4">
        <div className="space-y-0">
          <div className="mb-3">
            <h2 className="text-sm font-semibold">Flow</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Edit waits and WhatsApp messages here.
            </p>
          </div>

          <div className="flex flex-col items-stretch">
            <button
              type="button"
              onClick={() => {
                setSelectedStepId(null);
                setPanelMode('start');
              }}
              className={cn(
                "rounded-lg border bg-card p-3 text-left transition-colors",
                "hover:border-primary/40",
                startSelected && "border-primary ring-2 ring-primary/20",
              )}
            >
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
                  <Play className="h-3.5 w-3.5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <p className="text-sm font-medium">Start</p>
                    <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                      {startBadge(campaign?.trigger_type)}
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground truncate">
                    {triggerLabel}
                  </p>
                </div>
              </div>
            </button>

            {sorted.map((step: any, index: number) => {
              const isGated = invitationStepOrder && step.step_order > invitationStepOrder;
              const isSelected = selectedStepId === step.id && panelMode === 'whatsapp';
              const templateData = WHATSAPP_TEMPLATES[step.template_type as keyof typeof WHATSAPP_TEMPLATES];

              return (
                <React.Fragment key={step.id}>
                  <Connector />
                  
                  {isGated && index === invitationStepOrder ? (
                    <div className="rounded-lg border bg-amber-50/50 border-amber-200/60 p-2.5">
                      <div className="flex items-start gap-2">
                        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-amber-500/10 text-amber-700 mt-0.5">
                          <Clock className="h-3.5 w-3.5" />
                        </div>
                        <div className="min-w-0 flex-1 space-y-2">
                          <p className="text-[10px] text-amber-700/80">Wait before WhatsApp {step.step_order}</p>
                          <p className="text-xs font-medium text-amber-800">Waits until RSVP accepted</p>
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
                      "rounded-lg border bg-card p-3 transition-colors",
                      isSelected && "border-primary ring-2 ring-primary/20",
                      !step.is_enabled && "opacity-60"
                    )}
                  >
                    <button
                      type="button"
                      className="w-full text-left"
                      onClick={() => {
                        setSelectedStepId(step.id);
                        setPanelMode('whatsapp');
                      }}
                    >
                      <div className="flex items-start gap-2.5">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#25D366]/10 text-[#25D366]">
                          <MessageSquare className="h-3.5 w-3.5" />
                        </div>
                        <div className="min-w-0 flex-1 relative pr-4">
                          <p className="text-[10px] text-muted-foreground mb-0.5">
                            WhatsApp {step.step_order}
                          </p>
                          <p className="text-sm font-medium truncate">
                            {templateData?.label || step.template_type}
                          </p>
                          {!templateData?.approved && (
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-500 absolute top-1 right-0" />
                          )}
                        </div>
                      </div>
                    </button>
                  </div>
                </React.Fragment>
              );
            })}

            {/* The flow is fixed. A campaign is created with its full set of
                steps in the right order (see _auto_fill_steps), and there are
                only four templates, each usable once — so there was never a
                step to add or remove, only delays to tune. Offering add/delete
                let a campaign be left permanently broken. */}
            {sorted.length === 0 && (
              <p className="text-center text-[11px] text-muted-foreground pt-3">
                This campaign has no steps yet.
              </p>
            )}
          </div>
        </div>
      </div>

      {/* RIGHT PANEL: Step Detail & Preview */}
      <div className="rounded-xl border border-border bg-white p-4 sm:p-6 min-h-[420px]">
        {panelMode === 'start' ? (
          <div className="space-y-4 max-w-lg">
            <div>
              <h3 className="text-base font-semibold">Start</h3>
              <p className="text-sm text-muted-foreground mt-0.5">
                People join according to your Audience settings. Edit WhatsApp steps in this
                tab; change who joins on the Audience tab.
              </p>
            </div>
            <div className="rounded-md border bg-muted/40 px-3 py-3 space-y-2">
              <p className="text-sm font-medium">{triggerLabel || "Not configured"}</p>
              {/* The panel above tells you to change who joins on the Audience
                  tab, then leaves you to go and find it. This is the same
                  shortcut the email builder puts here. */}
              {onOpenAudience ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={onOpenAudience}
                >
                  Edit audience
                </Button>
              ) : null}
            </div>
          </div>
        ) : !selectedStep ? (
          <div className="flex h-full min-h-[300px] flex-col items-center justify-center text-muted-foreground p-8 text-center">
            <p>Select a step on the left to view details</p>
          </div>
        ) : (
          <div className="space-y-5">
            <div>
              <h3 className="text-base font-semibold">
                WhatsApp {selectedStep.step_order}
              </h3>
              <p className="text-sm text-muted-foreground mt-0.5">
                Configure when to send and view the message preview.
              </p>
              {!selectedTemplateDef?.approved && (
                <div className="mt-3 inline-flex items-center gap-1.5 rounded-md bg-amber-50 px-2.5 py-1.5 text-sm font-medium text-amber-800 ring-1 ring-inset ring-amber-600/20">
                  <AlertTriangle className="w-4 h-4" /> 
                  <span>Not yet approved by Meta. Campaign cannot send this step.</span>
                </div>
              )}
            </div>

            <div className="grid md:grid-cols-2 gap-8">
              {/* Configuration Column */}
              <div className="space-y-4">
                <div className="space-y-2">
                  <label className="text-sm font-medium">Template</label>
                  {/* Read-only: each step's template is assigned when the step
                      is added (the first still-unused one), and every template
                      may appear at most once, so there was never a real choice
                      to make here — only a list where most rows were greyed. */}
                  <div className="flex h-10 items-center rounded-md border bg-muted/40 px-3 text-sm">
                    {selectedTemplateDef?.label || selectedStep.template_type}
                  </div>
                </div>

                <div className="space-y-2 mt-4">
                  <label className="text-sm font-medium">When to send</label>
                  
                  {IMMEDIATE_TEMPLATES.includes(selectedStep.template_type) ? (
                    <div className="rounded-md bg-gray-50 border border-gray-200 p-3 text-sm text-gray-600">
                      {selectedStep.wait_for_condition === 'rsvp_accepted' 
                        ? 'Sends immediately after the person accepts the RSVP.' 
                        : 'Sends immediately when the person is enrolled.'}
                    </div>
                  ) : (
                    /* Stated, not edited. The wait is set in the flow on the
                       left; a second set of inputs here meant two controls for
                       one value, which is how they drift. The sentence stays
                       because the panel has the room to explain what the flow
                       only has room to label. */
                    <div className="space-y-2">
                      <div className="rounded-md border bg-muted/40 px-3 py-2.5 text-sm">
                        {waitSummary(selectedStep)}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Edit this in the flow on the left.
                      </p>

                      {/* The one thing said nowhere else. An event-anchored step
                          with no event date silently falls back to counting from
                          the previous message — a reminder that was set for the
                          day before the event then fires whenever the last
                          message happened to go out. */}
                      {(selectedStep.delay_anchor === "before_event_start" ||
                        selectedStep.delay_anchor === "after_event_end") && (
                        <p className="text-xs text-muted-foreground">
                          Set the event&apos;s date for this to be exact — without
                          one it falls back to counting from the previous message.
                        </p>
                      )}

                      {/* The flow has room for a line; this has room for what
                          actually happens, which is not what "missed" usually
                          means — the step is dropped, not delayed. */}
                      {waitAlreadyPassed(selectedStep, event) && (
                        <div className="flex items-start gap-2 rounded-md bg-amber-50 p-2.5 ring-1 ring-inset ring-amber-600/20">
                          <AlertTriangle
                            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600"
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

                {/* Sits under the only editable control on this panel, so the
                    read-only Template field above it stops reading as broken. */}
                <div className="flex items-start gap-2 rounded-md border border-border bg-muted/40 p-3 mt-4">
                  <Lock
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground"
                    aria-hidden
                  />
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    These templates are approved by Meta, so they can&apos;t be
                    changed or removed. You can still edit when each one is sent.
                  </p>
                </div>
              </div>

              {/* Preview Column */}
              <div className="space-y-2">
                <label className="text-sm font-medium">Message Preview</label>
                <div className="rounded-xl bg-[#efeae2] p-4 flex flex-col items-center justify-center min-h-[300px] border border-border">
                  {selectedTemplateDef ? (
                    <div className="w-full max-w-[280px] bg-white rounded-xl shadow-sm overflow-hidden text-[14px] leading-snug relative">
                      <div className="p-3">
                        {selectedTemplateDef.media && (
                          <div className="w-full h-28 bg-gray-100 rounded-md mb-2 flex items-center justify-center text-gray-400 text-xs border border-dashed border-border">
                            {selectedTemplateDef.media}
                          </div>
                        )}
                        {selectedTemplateDef.header && (
                          <div className="font-bold text-gray-900 mb-1">
                            {selectedTemplateDef.header}
                          </div>
                        )}
                        <div className="text-gray-800 whitespace-pre-wrap">
                          {selectedTemplateDef.body}
                        </div>
                      </div>
                      
                      {selectedTemplateDef.buttons.length > 0 && (
                        <div className="border-t border-border bg-white divide-y divide-border">
                          {selectedTemplateDef.buttons.map((btn, i) => (
                            <div key={i} className="py-2.5 text-center text-[#00a884] font-medium text-[15px] cursor-default bg-white hover:bg-gray-50">
                              {btn}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="text-sm text-gray-500 mt-10">No preview available</div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
