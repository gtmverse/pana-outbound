// @ts-nocheck
import { useState, useRef, useEffect, useMemo, useCallback } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  Handle,
  Position,
  BackgroundVariant,
  useNodesState,
  useEdgesState,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";

import {
  Zap,
  Plus,
  UserPlus,
  MessageSquare,
  Mail,
  UserCheck,
  Trash2,
  Clock,
  ChevronDown,
  ChevronUp,
  GripVertical,
  Tag,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  Globe,
  GitBranch,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const SUPPORTED_TIMEZONES = [
  { value: "Asia/Kolkata", label: "Asia/Kolkata (IST +05:30)" },
  { value: "UTC", label: "UTC (+00:00)" },
  { value: "America/New_York", label: "America/New_York (EST/EDT)" },
  { value: "America/Los_Angeles", label: "America/Los_Angeles (PST/PDT)" },
  { value: "Europe/London", label: "Europe/London (GMT/BST)" },
  { value: "Europe/Paris", label: "Europe/Paris (CET/CEST)" },
  { value: "Asia/Dubai", label: "Asia/Dubai (GST +04:00)" },
  { value: "Asia/Singapore", label: "Asia/Singapore (SGT +08:00)" },
  { value: "Australia/Sydney", label: "Australia/Sydney (AEST/AEDT)" },
];

const MENU_ITEMS = [
  {
    id: "check_connection",
    title: "Check Connection",
    subtitle: "Verify 1st-degree connection status",
    icon: UserCheck,
    color: "text-teal-600 dark:text-teal-400",
    bg: "bg-teal-50 dark:bg-teal-950/50",
    border: "border-teal-200 dark:border-teal-800/80",
    category: "Actions",
  },
  {
    id: "connection_request",
    title: "Connection Request",
    subtitle: "Send LinkedIn invitation with optional note",
    icon: UserPlus,
    color: "text-violet-600 dark:text-violet-400",
    bg: "bg-violet-50 dark:bg-violet-950/50",
    border: "border-violet-200 dark:border-violet-800/80",
    category: "Actions",
  },
  {
    id: "direct_message",
    title: "Direct Message",
    subtitle: "Send 1st-degree LinkedIn direct message",
    icon: MessageSquare,
    color: "text-blue-600 dark:text-blue-400",
    bg: "bg-blue-50 dark:bg-blue-950/50",
    border: "border-blue-200 dark:border-blue-800/80",
    category: "Actions",
  },
  {
    id: "inmail",
    title: "InMail",
    subtitle: "Send Sales Navigator InMail message",
    icon: Mail,
    color: "text-indigo-600 dark:text-indigo-400",
    bg: "bg-indigo-50 dark:bg-indigo-950/50",
    border: "border-indigo-200 dark:border-indigo-800/80",
    category: "Actions",
  },
];

const TAG_HELPERS = ["FIRST_NAME", "COMPANY", "TITLE"];

/** Perform complete client-side node validation according to strict execution rules */
export function validateSequenceNode(step, idx, allSteps = []) {
  const errors = [];
  const warnings = [];

  const todayStr = new Date().toISOString().split("T")[0];
  const stepDate = step.date || (step.scheduled_at ? step.scheduled_at.split("T")[0] : todayStr);
  const stepTime = step.time || (step.scheduled_at && step.scheduled_at.includes("T") ? step.scheduled_at.split("T")[1].substring(0, 5) : "09:00");
  const stepTz = step.timezone || "Asia/Kolkata";

  if (stepTz && !SUPPORTED_TIMEZONES.some((tz) => tz.value === stepTz)) {
    errors.push(`Invalid timezone: ${stepTz}`);
  }

  // Validate action type
  const isSupportedAction = ["check_connection", "connection_request", "invite", "direct_message", "message", "inmail", "condition", "wait", "delay"].includes(step.action_type);
  if (!isSupportedAction) {
    errors.push(`Unsupported action type: ${step.action_type}`);
  }

  // Content requirements
  if (["direct_message", "message", "inmail"].includes(step.action_type)) {
    if (!step.message_text || !step.message_text.trim()) {
      errors.push("Message content is required for DMs & InMails");
    }
  }

  if (step.action_type === "connection_request" || step.action_type === "invite") {
    if (step.message_text && step.message_text.length > 300) {
      errors.push("Connection request notes cannot exceed 300 characters");
    }
  }

  // Check ordering chronologically vs preceding step
  if (idx > 0 && allSteps[idx - 1]) {
    const prev = allSteps[idx - 1];
    const prevDate = prev.date || (prev.scheduled_at ? prev.scheduled_at.split("T")[0] : "");
    const prevTime = prev.time || (prev.scheduled_at && prev.scheduled_at.includes("T") ? prev.scheduled_at.split("T")[1].substring(0, 5) : "");

    if (prevDate && prevTime && stepDate && stepTime) {
      const prevDtStr = `${prevDate}T${prevTime}:00`;
      const currDtStr = `${stepDate}T${stepTime}:00`;
      if (new Date(currDtStr) < new Date(prevDtStr)) {
        warnings.push(`Scheduled before Step #${idx}`);
      }
    }
  }

  const isValid = errors.length === 0;

  let configSummary = "";
  if (step.action_type === "check_connection") {
    configSummary = "Check 1st-degree profile connection status";
  } else if (step.action_type === "connection_request" || step.action_type === "invite") {
    configSummary =
      step.send_note !== false && step.message_text
        ? `Invite with note (${step.message_text.length} chars)`
        : "Invite without note";
  } else if (step.action_type === "inmail") {
    configSummary = step.message_text ? `InMail: "${step.message_text.substring(0, 30)}..."` : "InMail template missing";
  } else {
    configSummary = step.message_text ? `DM: "${step.message_text.substring(0, 30)}..."` : "DM template missing";
  }

  return {
    isValid,
    errors,
    warnings,
    statusLabel: isValid ? "Configured & Ready" : "Requires Configuration",
    configSummary,
  };
}

function getBranchConfig(actionType) {
  switch (actionType) {
    case "connection_request":
    case "invite":
      return {
        hasBranches: true,
        leftLabel: "ACCEPTED",
        leftHandleId: "accepted",
        leftColor: "text-emerald-700 bg-emerald-50 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800",
        leftSub: "connected",
        rightLabel: "IGNORED",
        rightHandleId: "pending",
        rightColor: "text-slate-600 bg-slate-100 border-slate-200 dark:bg-slate-900/60 dark:text-slate-300 dark:border-slate-800",
        rightSub: "not accepted",
      };
    case "check_connection":
      return {
        hasBranches: true,
        leftLabel: "CONNECTED",
        leftHandleId: "connected",
        leftColor: "text-emerald-700 bg-emerald-50 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800",
        leftSub: "is 1st connection",
        rightLabel: "NOT CONNECTED",
        rightHandleId: "not_connected",
        rightColor: "text-rose-700 bg-rose-50 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800",
        rightSub: "not connected",
      };
    default:
      return { hasBranches: false, singleHandleId: "default" };
  }
}

/** Popover menu for adding the next action step */
function ActionDropdownMenu({ open, onSelect, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    function handleClick(e) {
      if (ref.current && !ref.current.contains(e.target)) onClose?.();
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      ref={ref}
      className="absolute left-1/2 top-full z-[9999] mt-2 w-64 -translate-x-1/2 rounded-2xl border border-slate-200 bg-white p-2 shadow-2xl dark:border-slate-800 dark:bg-slate-900 animate-in fade-in-50 zoom-in-95 duration-150"
    >
      <div className="px-2 py-1.5 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
        Select Action Step
      </div>
      <div className="space-y-1">
        {MENU_ITEMS.map((item) => {
          const IconComp = item.icon;
          return (
            <button
              key={item.id}
              onClick={(e) => {
                e.stopPropagation();
                onSelect(item.id);
              }}
              className="flex w-full items-start gap-2.5 rounded-xl p-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors group cursor-pointer"
            >
              <div
                className={cn(
                  "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border shadow-2xs mt-0.5",
                  item.bg,
                  item.border
                )}
              >
                <IconComp className={cn("h-4 w-4", item.color)} />
              </div>
              <div>
                <div className="text-xs font-bold text-foreground group-hover:text-orange-600 transition-colors">
                  {item.title}
                </div>
                <div className="text-[10px] text-muted-foreground">{item.subtitle}</div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function AddStepButton({
  menuKey,
  activeKey,
  onOpen,
  onClose,
  onSelect,
  hoverClass = "hover:border-orange-400 hover:text-orange-600 hover:bg-orange-50/50",
}) {
  return (
    <div className="relative flex justify-center nodrag">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          if (activeKey === menuKey) onClose();
          else onOpen(menuKey);
        }}
        className={cn(
          "flex items-center justify-center gap-1 rounded-xl border border-dashed border-slate-300 bg-white px-3 py-1.5 text-[10px] font-bold text-slate-500 transition-all dark:border-slate-700 dark:bg-slate-950/50 hover:border-orange-500 hover:text-orange-600 hover:bg-orange-50",
          hoverClass
        )}
      >
        <Plus className="h-3 w-3" /> Add Step
      </button>
      <ActionDropdownMenu
        open={activeKey === menuKey}
        onSelect={onSelect}
        onClose={onClose}
      />
    </div>
  );
}

function VariableTagHelper({ onInsert }) {
  return (
    <div className="flex items-center gap-1 pt-1 nodrag flex-wrap">
      <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-0.5 mr-0.5">
        <Tag className="h-2.5 w-2.5" /> Tags:
      </span>
      {TAG_HELPERS.map((tag) => (
        <button
          key={tag}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onInsert(`[${tag}]`);
          }}
          className="rounded-md bg-slate-100 px-2 py-0.5 text-[9px] font-bold text-slate-600 hover:bg-orange-100 hover:text-orange-700 transition-colors dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-orange-950 dark:hover:text-orange-400 cursor-pointer"
        >
          +{tag}
        </button>
      ))}
    </div>
  );
}

/** Per-step delay & schedule panel (Days, Hours, Minutes + inherited Timezone) */
function StepSchedulingPanel({ step, sequenceTimezone = "Asia/Kolkata", onUpdate }) {
  const [open, setOpen] = useState(false);

  const delayDays = Number(step.delay_days ?? step.days ?? 0);
  const delayHours = Number(step.delay_hours ?? step.hours ?? 0);
  const delayMinutes = Number(step.delay_minutes ?? step.minutes ?? 0);

  const tzShort = (sequenceTimezone || "Asia/Kolkata").split("/").pop().replace("_", " ");

  const formattedValue = useMemo(() => {
    const parts = [];
    if (delayDays > 0) parts.push(`${delayDays}d`);
    if (delayHours > 0) parts.push(`${delayHours}h`);
    if (delayMinutes > 0) parts.push(`${delayMinutes}m`);
    const delayText = parts.length > 0 ? parts.join(" ") : "0d 0h 0m";
    return `${delayText} (${tzShort})`;
  }, [delayDays, delayHours, delayMinutes, tzShort]);

  const updateDelay = (field, value) => {
    const parsed = Math.max(0, parseInt(value, 10) || 0);
    const nextDays = field === "days" ? parsed : delayDays;
    const nextHours = field === "hours" ? Math.min(23, parsed) : delayHours;
    const nextMinutes = field === "minutes" ? Math.min(59, parsed) : delayMinutes;

    onUpdate?.({
      delay_days: nextDays,
      delay_hours: nextHours,
      delay_minutes: nextMinutes,
      days: nextDays,
      hours: nextHours,
      minutes: nextMinutes,
      timezone: sequenceTimezone,
    });
  };

  return (
    <div className="border-t border-slate-100 pt-2 dark:border-slate-800 nodrag cursor-default">
      <button
        onClick={(e) => {
          e.stopPropagation();
          setOpen((o) => !o);
        }}
        className="flex w-full items-center justify-between text-[11px] font-semibold text-slate-500 hover:text-slate-800 px-0.5 cursor-pointer group"
      >
        <span className="flex items-center gap-1.5">
          <Clock className="h-3.5 w-3.5 text-slate-400 group-hover:text-orange-500 transition-colors" />
          Execution Delay
          <span className="ml-1 rounded-full bg-orange-100 px-2 py-0.5 text-[9px] text-orange-600 font-bold border border-orange-200/60 dark:bg-orange-950/60 dark:text-orange-400 dark:border-orange-900/60">
            {formattedValue}
          </span>
        </span>
        {open ? (
          <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
        ) : (
          <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
        )}
      </button>

      {open && (
        <div className="mt-2 space-y-2.5 rounded-2xl bg-slate-50/80 p-3 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 cursor-default animate-in fade-in-50 duration-150">
          <div className="grid grid-cols-3 gap-2 nodrag">
            <div>
              <label className="block text-[9px] font-bold text-slate-400 uppercase mb-1">
                Days
              </label>
              <Input
                type="number"
                min="0"
                value={delayDays}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => updateDelay("days", e.target.value)}
                className="h-8 text-[11px] font-medium rounded-xl px-2 bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800 focus:ring-1 focus:ring-orange-500 text-center cursor-text"
                placeholder="0"
              />
            </div>
            <div>
              <label className="block text-[9px] font-bold text-slate-400 uppercase mb-1">
                Hours
              </label>
              <Input
                type="number"
                min="0"
                max="23"
                value={delayHours}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => updateDelay("hours", e.target.value)}
                className="h-8 text-[11px] font-medium rounded-xl px-2 bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800 focus:ring-1 focus:ring-orange-500 text-center cursor-text"
                placeholder="0"
              />
            </div>
            <div>
              <label className="block text-[9px] font-bold text-slate-400 uppercase mb-1">
                Min
              </label>
              <Input
                type="number"
                min="0"
                max="59"
                value={delayMinutes}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => updateDelay("minutes", e.target.value)}
                className="h-8 text-[11px] font-medium rounded-xl px-2 bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800 focus:ring-1 focus:ring-orange-500 text-center cursor-text"
                placeholder="0"
              />
            </div>
          </div>

          <div className="flex items-center justify-between text-[10px] text-muted-foreground pt-1 border-t border-slate-200/60 dark:border-slate-800">
            <span className="flex items-center gap-1 font-medium">
              <Globe className="h-3 w-3 text-orange-500" />
              Timezone
            </span>
            <span className="font-semibold text-foreground">
              {sequenceTimezone} (Step 1 Schedule)
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

function makeNewStep(actionId) {
  return {
    id: `step_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    action_type: actionId,
    delay_days: 0,
    delay_hours: 0,
    delay_minutes: 0,
    message_text:
      actionId === "connection_request" || actionId === "invite"
        ? `Hi {{First Name}},\nI came across your profile and thought it would be great to connect. Looking forward to staying connected!s.`
        : actionId === "direct_message" || actionId === "message"
        ? "Thanks for connecting, {{First Name}}!"
        : actionId === "inmail"
        ? `Hi {{First Name}},\nI came across your profile and thought it would be great to connect. I’m always interested in connecting with professionals in {{Industry/Area}} and exchanging ideas.\nWould be great to stay connected and learn more about what you’re working on.\nBest,\n {{Sender Name}}`
        : "",
    send_note: true,
    accepted_steps: [],
    ignored_steps: [],
    is_enabled: true,
  };
}

/** ReactFlow Custom Trigger Node */
function TriggerNodeComponent({ data }) {
  const { hasSteps, onAddStep, activeMenuKey, onOpenMenu, onCloseMenu } = data;
  return (
    <div className="relative w-[340px] rounded-3xl border border-orange-300/80 bg-white shadow-md dark:border-orange-900/80 dark:bg-card cursor-default group hover:shadow-lg transition-all">
      <div className="flex items-center justify-between bg-gradient-to-r from-amber-500/10 via-orange-500/10 to-amber-500/5 px-4 py-3 border-b border-orange-100 dark:bg-orange-950/40 dark:border-orange-900/60 cursor-move rounded-t-3xl">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-sm">
            <Zap className="h-4 w-4 fill-current" />
          </div>
          <div>
            <h3 className="text-xs font-bold text-foreground flex items-center gap-1.5">
              Sequence Start{" "}
              <span className="rounded-md bg-orange-100 px-1.5 py-0.5 text-[8px] font-extrabold text-orange-600 uppercase">
                TRIGGER
              </span>
            </h3>
            <p className="text-[10px] text-muted-foreground font-medium">
              Lead enrolled into campaign
            </p>
          </div>
        </div>
        <GripVertical className="h-4 w-4 text-slate-300 group-hover:text-slate-400 transition-colors" />
      </div>

      {!hasSteps && (
        <div className="p-4 text-center">
          <AddStepButton
            menuKey="trigger"
            activeKey={activeMenuKey}
            onOpen={onOpenMenu}
            onClose={onCloseMenu}
            onSelect={(actionId) => {
              onAddStep?.(makeNewStep(actionId), 0);
              onCloseMenu();
            }}
          />
        </div>
      )}

      <Handle
        type="source"
        position={Position.Bottom}
        id="trigger-output"
        className="!h-3.5 !w-3.5 !bg-orange-500 !border-2 !border-white shadow-md ring-2 ring-orange-200/50"
      />
    </div>
  );
}

/** ReactFlow Custom Step Node */
function StepNodeComponent({ data }) {
  const { step, idx, allSteps, sequenceTimezone = "Asia/Kolkata", onDelete, onUpdate, activeMenuKey, onOpenMenu, onCloseMenu, onAddStepBranch } =
    data;
  const branchCfg = getBranchConfig(step.action_type);
  const menuItem = MENU_ITEMS.find((m) => m.id === step.action_type) || MENU_ITEMS[0];
  const IconComp = menuItem.icon;

  const validation = validateSequenceNode(step, idx, allSteps);

  const hasText = ["connection_request", "invite", "direct_message", "message", "inmail"].includes(step.action_type);

  const handleTagInsert = (tagStr) => {
    const current = step.message_text || "";
    onUpdate(step.id || idx, { message_text: current ? `${current} ${tagStr}` : tagStr });
  };

  const isCurrentMenuActive = activeMenuKey?.includes(String(step.id || idx));

  return (
    <div
      style={{ zIndex: isCurrentMenuActive ? 9999 : 1 }}
      className={cn(
        "relative w-[340px] rounded-3xl border bg-white shadow-md dark:bg-card cursor-default group hover:shadow-lg transition-all",
        validation.isValid
          ? "border-slate-200/90 dark:border-slate-800"
          : "border-rose-400 dark:border-rose-900 ring-2 ring-rose-100 dark:ring-rose-950/40"
      )}
    >
      <Handle
        type="target"
        position={Position.Top}
        id="target"
        className="!h-3.5 !w-3.5 !bg-orange-500 !border-2 !border-white shadow-md ring-2 ring-orange-200/50"
      />

      {/* Header bar */}
      <div className="flex items-center justify-between px-3 pt-3.5 pb-3 border-b border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 cursor-move rounded-t-3xl">
        <div className="flex items-center gap-2.5">
          <GripVertical className="h-4 w-4 text-slate-300 group-hover:text-slate-400 transition-colors" />
          <div
            className={cn(
              "flex h-7 w-7 items-center justify-center rounded-xl border shadow-2xs",
              menuItem.bg,
              menuItem.border,
            )}
          >
            <IconComp className={cn("h-4 w-4", menuItem.color)} />
          </div>
          <div>
            <h3 className="text-xs font-bold text-foreground flex items-center gap-1.5">
              {menuItem.title}
            </h3>
            <p className="text-[10px] text-muted-foreground font-medium truncate max-w-[130px]">
              {validation.configSummary}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="rounded-md bg-orange-50 border border-orange-200/80 px-2 py-0.5 text-[9px] font-extrabold text-orange-600 dark:bg-orange-950/60 dark:border-orange-900/60 dark:text-orange-400">
            STEP #{idx + 1}
          </span>
          <Button
            size="icon"
            variant="ghost"
            className="h-6 w-6 text-slate-300 hover:text-red-500 hover:bg-red-50 nodrag cursor-pointer rounded-lg"
            onClick={(e) => {
              e.stopPropagation();
              onDelete(step.id || idx);
            }}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {/* Validation status badge bar */}
      <div className="px-4 py-1.5 border-b border-slate-100 dark:border-slate-800/80 bg-slate-50/30 dark:bg-slate-900/20 flex items-center justify-between text-[10px]">
        <div className="flex items-center gap-1 font-semibold">
          {validation.isValid ? (
            <span className="text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
              <CheckCircle2 className="h-3 w-3" /> Configured & Valid
            </span>
          ) : (
            <span className="text-rose-600 dark:text-rose-400 flex items-center gap-1">
              <AlertCircle className="h-3 w-3" /> Configuration Required
            </span>
          )}
        </div>
        {validation.errors.length > 0 && (
          <span className="text-rose-500 font-bold">
            {validation.errors[0]}
          </span>
        )}
      </div>

      {/* Card Body */}
      <div className="px-4 py-3.5 space-y-3 cursor-default">
        {(step.action_type === "connection_request" || step.action_type === "invite") && (
          <div className="flex items-center gap-2 pt-1 pb-1 text-xs nodrag">
            <input
              type="checkbox"
              id={`send_note_${step.id || idx}`}
              checked={step.send_note !== false}
              onChange={(e) =>
                onUpdate(step.id || idx, {
                  send_note: e.target.checked,
                  message_text: e.target.checked ? step.message_text : "",
                })
              }
              className="rounded border-slate-300 text-orange-600 focus:ring-orange-500 cursor-pointer"
            />
            <label htmlFor={`send_note_${step.id || idx}`} className="text-slate-700 dark:text-slate-300 font-medium select-none cursor-pointer">
              Send note with connection request
            </label>
          </div>
        )}

        {(step.action_type === "connection_request" || step.action_type === "invite") &&
          step.send_note !== false && (
            <p className="text-[10px] leading-relaxed text-muted-foreground -mt-1">
              Only the first 3 connection requests per LinkedIn account each day carry the
              note. The rest are still sent, without one.
            </p>
          )}

        {hasText && (step.send_note !== false || (step.action_type !== "connection_request" && step.action_type !== "invite")) && (
          <div className="space-y-1.5">
            <textarea
              rows={2}
              className="w-full rounded-2xl border border-slate-200 bg-slate-50/70 p-3 text-[11px] font-medium text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-orange-500 dark:border-slate-800 dark:bg-slate-900/50 resize-none nodrag cursor-text"
              placeholder={
                step.action_type === "connection_request" || step.action_type === "invite"
                  ? `Hi {{First Name}},\nI came across your profile...`
                  : step.action_type === "inmail"
                  ? `Hi {{First Name}},\nI came across your profile...`
                  : "Write direct message copy..."
              }
              value={step.message_text || ""}
              onChange={(e) =>
                onUpdate(step.id || idx, { message_text: e.target.value })
              }
            />
            <VariableTagHelper onInsert={handleTagInsert} />
          </div>
        )}

        <StepSchedulingPanel
          step={step}
          sequenceTimezone={sequenceTimezone}
          onUpdate={(updates) => onUpdate(step.id || idx, updates)}
        />

        {/* Branch Output Handles and Action Buttons */}
        {branchCfg.hasBranches ? (
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 gap-2 relative pb-2 px-2">
            <div className="flex flex-col items-center gap-1.5 rounded-2xl border border-emerald-200/80 bg-emerald-50/30 p-2 dark:bg-emerald-950/20 dark:border-emerald-900/50">
              <span className={cn("rounded-full border px-1.5 py-0.5 text-[8px] font-extrabold uppercase", branchCfg.leftColor)}>
                {branchCfg.leftLabel}
              </span>
              <AddStepButton
                menuKey={`branch_left_${step.id || idx}`}
                activeKey={activeMenuKey}
                onOpen={onOpenMenu}
                onClose={onCloseMenu}
                hoverClass="hover:border-emerald-500 hover:text-emerald-700 hover:bg-emerald-100/60 text-[10px] py-1 px-2.5"
                onSelect={(actionId) => {
                  onAddStepBranch?.(step.id || idx, branchCfg.leftHandleId, actionId);
                  onCloseMenu();
                }}
              />
              <Handle
                type="source"
                position={Position.Bottom}
                id={branchCfg.leftHandleId}
                style={{ left: "25%" }}
                className="!h-4 !w-4 !bg-emerald-500 !border-2 !border-white shadow-md ring-2 ring-emerald-200/50 cursor-crosshair"
              />
            </div>

            <div className="flex flex-col items-center gap-1.5 rounded-2xl border border-rose-200/80 bg-rose-50/30 p-2 dark:bg-rose-950/20 dark:border-rose-900/50">
              <span className={cn("rounded-full border px-1.5 py-0.5 text-[8px] font-extrabold uppercase", branchCfg.rightColor)}>
                {branchCfg.rightLabel}
              </span>
              <AddStepButton
                menuKey={`branch_right_${step.id || idx}`}
                activeKey={activeMenuKey}
                onOpen={onOpenMenu}
                onClose={onCloseMenu}
                hoverClass="hover:border-rose-400 hover:text-rose-700 hover:bg-rose-100/60 text-[10px] py-1 px-2.5"
                onSelect={(actionId) => {
                  onAddStepBranch?.(step.id || idx, branchCfg.rightHandleId, actionId);
                  onCloseMenu();
                }}
              />
              <Handle
                type="source"
                position={Position.Bottom}
                id={branchCfg.rightHandleId}
                style={{ left: "75%" }}
                className="!h-4 !w-4 !bg-rose-500 !border-2 !border-white shadow-md ring-2 ring-rose-200/50 cursor-crosshair"
              />
            </div>
          </div>
        ) : (
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex justify-center relative pb-2">
            <AddStepButton
              menuKey={`single_${step.id || idx}`}
              activeKey={activeMenuKey}
              onOpen={onOpenMenu}
              onClose={onCloseMenu}
              onSelect={(actionId) => {
                onAddStepBranch?.(step.id || idx, "default", actionId);
                onCloseMenu();
              }}
            />
            <Handle
              type="source"
              position={Position.Bottom}
              id="default"
              style={{ left: "50%" }}
              className="!h-4 !w-4 !bg-orange-500 !border-2 !border-white shadow-md ring-2 ring-orange-200/50 cursor-crosshair"
            />
          </div>
        )}
      </div>
    </div>
  );
}

const nodeTypes = {
  triggerNode: TriggerNodeComponent,
  stepNode: StepNodeComponent,
};

function getEdgeStyleProps(sourceHandle) {
  const handleLower = str(sourceHandle || "").toLowerCase();
  if (handleLower === "connected" || handleLower === "accepted" || handleLower === "yes") {
    return {
      label: handleLower === "accepted" ? "Accepted" : "Connected",
      style: { stroke: "#10b981", strokeWidth: 3 },
      labelStyle: { fill: "#047857", fontWeight: 800, fontSize: 10 },
      labelBgStyle: { fill: "#ecfdf5", rx: 6, stroke: "#a7f3d0", strokeWidth: 1.5 },
      labelBgPadding: [8, 4],
    };
  }
  if (handleLower === "not_connected" || handleLower === "no") {
    return {
      label: "Not Connected",
      style: { stroke: "#f43f5e", strokeWidth: 3 },
      labelStyle: { fill: "#be123c", fontWeight: 800, fontSize: 10 },
      labelBgStyle: { fill: "#fff1f2", rx: 6, stroke: "#fecdd3", strokeWidth: 1.5 },
      labelBgPadding: [8, 4],
    };
  }
  if (handleLower === "pending" || handleLower === "ignored" || handleLower === "not_accepted") {
    return {
      label: "Ignored / Pending",
      style: { stroke: "#f59e0b", strokeWidth: 3 },
      labelStyle: { fill: "#b45309", fontWeight: 800, fontSize: 10 },
      labelBgStyle: { fill: "#fffbeb", rx: 6, stroke: "#fde68a", strokeWidth: 1.5 },
      labelBgPadding: [8, 4],
    };
  }
  return {
    style: { stroke: "#f97316", strokeWidth: 3 },
  };
}

function str(val) {
  return String(val || "");
}

function getStepId(val) {
  if (!val) return null;
  if (typeof val === "object") return val.id || null;
  return String(val);
}

export function LinkedInSequenceFlowCanvas({
  steps = [],
  sequenceTimezone = "Asia/Kolkata",
  onAddStep,
  onUpdateStep,
  onDeleteStep,
}) {
  const [activeMenuKey, setActiveMenuKey] = useState(null);
  const positionsRef = useRef(new Map());
  const [forceRender, setForceRender] = useState(0);

  const handleNodeDragStop = useCallback((evt, node) => {
    if (node && node.id && node.position) {
      positionsRef.current.set(`user_dragged_${node.id}`, node.position);
    }
  }, []);

  const handleAutoLayout = useCallback(() => {
    positionsRef.current.clear();
    setForceRender((v) => v + 1);
  }, []);

  const overallValidation = useMemo(() => {
    const results = steps.map((st, idx) => validateSequenceNode(st, idx, steps));
    const isValid = results.every((r) => r.isValid);
    const errorCount = results.filter((r) => !r.isValid).length;
    return { isValid, errorCount, results };
  }, [steps]);

  // Handle adding a step linked to a specific branch handle
  const handleAddStepBranch = useCallback(
    (sourceStepId, handleId, actionId) => {
      const newStep = makeNewStep(actionId);
      const parentIdx = steps.findIndex((s, idx) => s.id === sourceStepId || idx === sourceStepId);

      if (parentIdx !== -1) {
        const parentStep = steps[parentIdx];
        const hLower = str(handleId).toLowerCase();
        if (hLower === "connected" || hLower === "accepted" || hLower === "yes") {
          onUpdateStep?.(parentStep.id || parentIdx, { next_step_yes: newStep.id });
        } else if (hLower === "not_connected" || hLower === "pending" || hLower === "ignored" || hLower === "no") {
          onUpdateStep?.(parentStep.id || parentIdx, { next_step_no: newStep.id });
        } else {
          onUpdateStep?.(parentStep.id || parentIdx, { next_step_yes: newStep.id });
        }
      }
      positionsRef.current.delete(`user_dragged_${newStep.id}`);
      if (sourceStepId) {
        positionsRef.current.delete(`user_dragged_${sourceStepId}`);
      }
      onAddStep?.(newStep);
    },
    [steps, onAddStep, onUpdateStep]
  );

  const { initialNodes, initialEdges } = useMemo(() => {
    const nodes = [];
    const edges = [];

    if (steps.length === 0) {
      const triggerPos = positionsRef.current.get("user_dragged_trigger-node") || { x: 450, y: 30 };
      nodes.push({
        id: "trigger-node",
        type: "triggerNode",
        position: triggerPos,
        data: {
          hasSteps: false,
          onAddStep,
          activeMenuKey,
          onOpenMenu: setActiveMenuKey,
          onCloseMenu: () => setActiveMenuKey(null),
        },
      });
      return { initialNodes: nodes, initialEdges: edges };
    }

    // 1. Build map of steps
    const stepMap = new Map();
    steps.forEach((s, idx) => {
      const id = s.id || `step-${idx}`;
      stepMap.set(id, { step: s, idx });
    });

    // 2. Build children map & explicit target set
    const explicitTargetSet = new Set();
    steps.forEach((s) => {
      const yesId = getStepId(s.next_step_yes);
      const noId = getStepId(s.next_step_no);
      if (yesId) explicitTargetSet.add(yesId);
      if (noId) explicitTargetSet.add(noId);
    });

    const childrenMap = new Map();
    const hasParentSet = new Set();

    steps.forEach((s, idx) => {
      const id = s.id || `step-${idx}`;
      const children = [];

      const yesTarget = getStepId(s.next_step_yes);
      const noTarget = getStepId(s.next_step_no);

      const branchCfg = getBranchConfig(s.action_type);
      const yesHandle = branchCfg.hasBranches ? branchCfg.leftHandleId : "default";
      const noHandle = branchCfg.hasBranches ? branchCfg.rightHandleId : "no";

      if (yesTarget && stepMap.has(yesTarget)) {
        children.push({ id: yesTarget, handle: yesHandle });
        hasParentSet.add(yesTarget);
      }

      if (noTarget && stepMap.has(noTarget)) {
        children.push({ id: noTarget, handle: noHandle });
        hasParentSet.add(noTarget);
      }

      // Linear fallback connection if no explicit targets set, step is not a branch node, AND next step is NOT explicitly targeted by another branch
      if (!branchCfg.hasBranches && children.length === 0 && idx < steps.length - 1) {
        const nextId = steps[idx + 1].id || `step-${idx + 1}`;
        if (!hasParentSet.has(nextId) && !explicitTargetSet.has(nextId) && stepMap.has(nextId)) {
          children.push({ id: nextId, handle: "default", isFallback: true });
          hasParentSet.add(nextId);
        }
      }

      childrenMap.set(id, children);
    });

    // 3. Subtree width layout calculation
    const NODE_WIDTH = 340;
    const HORIZ_GAP = 90;
    const LEAF_SLOT_WIDTH = NODE_WIDTH + HORIZ_GAP; // 430px space per branch leaf slot
    const VERTICAL_LEVEL_GAP = 460;

    const subtreeWidths = new Map();
    const visitedCalc = new Set();

    function calcSubtreeWidth(nodeId) {
      if (visitedCalc.has(nodeId)) return subtreeWidths.get(nodeId) || LEAF_SLOT_WIDTH;
      visitedCalc.add(nodeId);

      const children = childrenMap.get(nodeId) || [];
      if (children.length === 0) {
        subtreeWidths.set(nodeId, LEAF_SLOT_WIDTH);
        return LEAF_SLOT_WIDTH;
      }

      let sumChildrenWidth = 0;
      children.forEach((child) => {
        sumChildrenWidth += calcSubtreeWidth(child.id);
      });

      const finalWidth = Math.max(LEAF_SLOT_WIDTH, sumChildrenWidth);
      subtreeWidths.set(nodeId, finalWidth);
      return finalWidth;
    }

    const rootId = steps[0].id || "step-0";
    calcSubtreeWidth(rootId);

    steps.forEach((s, idx) => {
      const id = s.id || `step-${idx}`;
      if (!visitedCalc.has(id)) {
        calcSubtreeWidth(id);
      }
    });

    // 4. Assign positions based on subtree widths
    const computedPosMap = new Map();
    const visitedAssign = new Set();

    function assignPositions(nodeId, x, y) {
      if (visitedAssign.has(nodeId)) return;
      visitedAssign.add(nodeId);

      computedPosMap.set(nodeId, { x, y });

      const children = childrenMap.get(nodeId) || [];
      if (children.length === 0) return;

      let totalChildWidth = 0;
      children.forEach((c) => {
        totalChildWidth += subtreeWidths.get(c.id) || LEAF_SLOT_WIDTH;
      });

      let currentX = x - totalChildWidth / 2;
      const nextY = y + VERTICAL_LEVEL_GAP;

      children.forEach((c) => {
        const cW = subtreeWidths.get(c.id) || LEAF_SLOT_WIDTH;
        const childCenterX = currentX + cW / 2;
        assignPositions(c.id, childCenterX, nextY);
        currentX += cW;
      });
    }

    const startRootX = 550;
    const startRootY = 190;
    assignPositions(rootId, startRootX, startRootY);

    // Place any disconnected orphan steps vertically below main layout
    let orphanY = startRootY + VERTICAL_LEVEL_GAP * 2;
    steps.forEach((s, idx) => {
      const id = s.id || `step-${idx}`;
      if (!computedPosMap.has(id)) {
        computedPosMap.set(id, { x: startRootX, y: orphanY });
        orphanY += VERTICAL_LEVEL_GAP;
      }
    });

    // 5. Trigger node position directly above root step
    const rootPos = computedPosMap.get(rootId) || { x: startRootX, y: startRootY };
    const triggerPos = positionsRef.current.get("user_dragged_trigger-node") || {
      x: rootPos.x,
      y: 30,
    };

    nodes.push({
      id: "trigger-node",
      type: "triggerNode",
      position: triggerPos,
      data: {
        hasSteps: steps.length > 0,
        onAddStep,
        activeMenuKey,
        onOpenMenu: setActiveMenuKey,
        onCloseMenu: () => setActiveMenuKey(null),
      },
    });

    // 6. Build node objects (merge manual drag overrides if available)
    steps.forEach((step, idx) => {
      const nodeId = step.id || `step-${idx}`;
      const defaultPos = computedPosMap.get(nodeId) || { x: startRootX, y: startRootY + idx * VERTICAL_LEVEL_GAP };
      const userPos = positionsRef.current.get(`user_dragged_${nodeId}`);
      const finalPos = userPos || defaultPos;

      nodes.push({
        id: nodeId,
        type: "stepNode",
        position: finalPos,
        data: {
          step,
          idx,
          allSteps: steps,
          sequenceTimezone,
          onDelete: (id) => onDeleteStep?.(id),
          onUpdate: (id, updates) => onUpdateStep?.(id, updates),
          onAddStep,
          onAddStepBranch: handleAddStepBranch,
          activeMenuKey,
          onOpenMenu: setActiveMenuKey,
          onCloseMenu: () => setActiveMenuKey(null),
        },
      });
    });

    // 7. Wire edge connections
    if (steps.length > 0) {
      edges.push({
        id: `e-trigger-${steps[0].id || '0'}`,
        source: "trigger-node",
        target: steps[0].id || `step-0`,
        sourceHandle: "trigger-output",
        targetHandle: "target",
        type: "smoothstep",
        style: { stroke: "#f97316", strokeWidth: 3 },
        animated: true,
      });

      steps.forEach((step, idx) => {
        const nodeId = step.id || `step-${idx}`;
        const branchCfg = getBranchConfig(step.action_type);

        const yesTarget = getStepId(step.next_step_yes);
        const noTarget = getStepId(step.next_step_no);

        const yesHandle = branchCfg.hasBranches ? branchCfg.leftHandleId : "default";
        const noHandle = branchCfg.hasBranches ? branchCfg.rightHandleId : "no";

        if (yesTarget && stepMap.has(yesTarget)) {
          const edgeProps = getEdgeStyleProps(yesHandle);
          edges.push({
            id: `edge-${nodeId}-${yesHandle}-${yesTarget}`,
            source: nodeId,
            target: yesTarget,
            sourceHandle: yesHandle,
            targetHandle: "target",
            type: "smoothstep",
            animated: true,
            ...edgeProps,
          });
        } else if (!noTarget && idx < steps.length - 1 && !branchCfg.hasBranches) {
          // Fallback linear connection ONLY IF next step is not explicitly targeted by any branch
          const nextNodeId = steps[idx + 1].id || `step-${idx + 1}`;
          if (stepMap.has(nextNodeId) && !explicitTargetSet.has(nextNodeId)) {
            edges.push({
              id: `edge-${nodeId}-linear-${nextNodeId}`,
              source: nodeId,
              target: nextNodeId,
              sourceHandle: "default",
              targetHandle: "target",
              type: "smoothstep",
              style: { stroke: "#f97316", strokeWidth: 3 },
              animated: true,
            });
          }
        }

        if (noTarget && branchCfg.hasBranches && stepMap.has(noTarget)) {
          const edgeProps = getEdgeStyleProps(noHandle);
          edges.push({
            id: `edge-${nodeId}-${noHandle}-${noTarget}`,
            source: nodeId,
            target: noTarget,
            sourceHandle: noHandle,
            targetHandle: "target",
            type: "smoothstep",
            animated: true,
            ...edgeProps,
          });
        }
      });
    }

    return { initialNodes: nodes, initialEdges: edges };
  }, [steps, onAddStep, onUpdateStep, onDeleteStep, activeMenuKey, handleAddStepBranch, forceRender]);

  const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges);

  const handleNodesChange = useCallback(
    (changes) => {
      onNodesChange(changes);
      changes.forEach((change) => {
        if (change.type === "position" && change.position) {
          positionsRef.current.set(`user_dragged_${change.id}`, change.position);
        }
      });
    },
    [onNodesChange]
  );

  const onConnect = useCallback(
    (params) => {
      const { source, target, sourceHandle } = params;
      const edgeProps = getEdgeStyleProps(sourceHandle);
      const newEdge = {
        id: `e-${source}-${sourceHandle || "def"}-${target}`,
        source,
        target,
        sourceHandle,
        targetHandle: "target",
        type: "smoothstep",
        animated: true,
        ...edgeProps,
      };

      setEdges((eds) => [...eds.filter((e) => !(e.source === source && e.sourceHandle === sourceHandle)), newEdge]);

      // Update parent step next_step_yes or next_step_no link
      const srcIdx = steps.findIndex((s, i) => s.id === source || i === source);
      if (srcIdx !== -1) {
        const handleLower = str(sourceHandle).toLowerCase();
        if (handleLower === "not_connected" || handleLower === "pending" || handleLower === "ignored" || handleLower === "no") {
          onUpdateStep?.(steps[srcIdx].id || srcIdx, { next_step_no: target });
        } else {
          onUpdateStep?.(steps[srcIdx].id || srcIdx, { next_step_yes: target });
        }
      }
    },
    [steps, onUpdateStep, setEdges]
  );

  useEffect(() => {
    setNodes(initialNodes);
    setEdges(initialEdges);
  }, [initialNodes, initialEdges, setNodes, setEdges]);

  return (
    <div className="relative h-[740px] w-full rounded-3xl border border-slate-200/90 bg-slate-50/50 dark:bg-slate-950/40 overflow-hidden shadow-xs">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={handleNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onNodeDragStop={handleNodeDragStop}
        nodeTypes={nodeTypes}
        panOnDrag={true}
        nodesDraggable={true}
        elementsSelectable={true}
        zoomOnScroll={false}
        zoomOnPinch={true}
        panOnScroll={true}
        preventScrolling={false}
        fitView={false}
        className="bg-transparent cursor-default"
      >
        <Background variant={BackgroundVariant.Dots} gap={24} size={1.2} color="#cbd5e1" />
        <Controls className="!bg-white/90 !backdrop-blur-md !border-slate-200/90 !shadow-lg dark:!bg-slate-900/90 dark:!border-slate-800 rounded-2xl p-1" />
      </ReactFlow>

      {/* Floating Status & Auto-Layout HUD Header */}
      <div className="absolute top-4 right-4 z-20 pointer-events-auto flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-white/90 px-4 py-2.5 shadow-sm backdrop-blur-md dark:bg-slate-900/90 dark:border-slate-800">
        <div className="flex items-center gap-2">
          {overallValidation.isValid ? (
            <span className="flex h-2.5 w-2.5 rounded-full bg-emerald-500 animate-pulse" />
          ) : (
            <span className="flex h-2.5 w-2.5 rounded-full bg-rose-500 animate-pulse" />
          )}
          <span className="text-xs font-extrabold text-slate-800 dark:text-slate-200">
            Sequence Flow: {steps.length} {steps.length === 1 ? "Step" : "Steps"}
          </span>
        </div>
        <div className="h-4 w-px bg-slate-200 dark:bg-slate-800" />
        <div>
          {overallValidation.isValid ? (
            <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
              <ShieldCheck className="h-3.5 w-3.5" /> Valid & Ready to Launch
            </span>
          ) : (
            <span className="text-[11px] font-bold text-rose-600 dark:text-rose-400 flex items-center gap-1">
              <AlertCircle className="h-3.5 w-3.5" /> {overallValidation.errorCount} {overallValidation.errorCount === 1 ? "Step Error" : "Step Errors"}
            </span>
          )}
        </div>
        <div className="h-4 w-px bg-slate-200 dark:bg-slate-800" />
        <Button
          size="sm"
          variant="ghost"
          onClick={handleAutoLayout}
          className="h-7 text-[11px] font-bold text-orange-600 hover:bg-orange-50 dark:text-orange-400 dark:hover:bg-orange-950/50 rounded-xl px-2.5 flex items-center gap-1.5 cursor-pointer"
          title="Reset tree positions and auto-align nodes"
        >
          <GitBranch className="h-3.5 w-3.5" />
          Auto-Align Tree
        </Button>
      </div>
    </div>
  );
}

