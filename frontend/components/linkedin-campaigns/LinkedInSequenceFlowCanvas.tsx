// @ts-nocheck
import { useState, useRef, useEffect, useMemo, useCallback } from "react";

import {
  Plus,
  UserPlus,
  MessageSquare,
  Mail,
  UserCheck,
  Trash2,
  Clock,
  Tag,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  Globe,
  GitBranch,
  Send,
  Search,
  ZoomIn,
  ZoomOut,
  LocateFixed,
  X,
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
    subtitle: "Is the lead in your LinkedIn network (1st)?",
    icon: UserCheck,
    color: "text-teal-600 dark:text-teal-400",
    bg: "bg-teal-50 dark:bg-teal-950/50",
    border: "border-teal-200 dark:border-teal-800/80",
    category: "Conditions",
  },
  {
    id: "connection_request",
    title: "Connection Request",
    subtitle: "Send LinkedIn invitation with optional note",
    icon: UserPlus,
    color: "text-violet-600 dark:text-violet-400",
    bg: "bg-violet-50 dark:bg-violet-950/50",
    border: "border-violet-200 dark:border-violet-800/80",
    category: "Steps",
  },
  {
    id: "direct_message",
    title: "Direct Message",
    subtitle: "Send 1st-degree LinkedIn direct message",
    icon: MessageSquare,
    color: "text-blue-600 dark:text-blue-400",
    bg: "bg-blue-50 dark:bg-blue-950/50",
    border: "border-blue-200 dark:border-blue-800/80",
    category: "Steps",
  },
  {
    id: "inmail",
    title: "InMail",
    subtitle: "Send Sales Navigator InMail message",
    icon: Mail,
    color: "text-indigo-600 dark:text-indigo-400",
    bg: "bg-indigo-50 dark:bg-indigo-950/50",
    border: "border-indigo-200 dark:border-indigo-800/80",
    category: "Steps",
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

/** Step picker: search plus Steps / Conditions tabs, limited to `items` */
function ActionDropdownMenu({ open, onSelect, onClose, items = MENU_ITEMS }) {
  const ref = useRef(null);
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState("Steps");

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setTab("Steps");
    // Bring the whole picker into view when it opens near the bottom of the canvas
    const frame = requestAnimationFrame(() =>
      ref.current?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "nearest" })
    );
    return () => cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function handleClick(e) {
      if (ref.current && !ref.current.contains(e.target)) onClose?.();
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [open, onClose]);

  if (!open) return null;

  const q = query.trim().toLowerCase();
  const visible = items.filter((item) =>
    q ? `${item.title} ${item.subtitle}`.toLowerCase().includes(q) : item.category === tab
  );

  return (
    <div
      ref={ref}
      onMouseDown={(e) => e.stopPropagation()}
      className="absolute left-1/2 top-full z-[9999] mt-2 w-72 -translate-x-1/2 rounded-xl border border-slate-200 bg-white p-2 text-left shadow-2xl dark:border-slate-800 dark:bg-slate-900 animate-in fade-in-50 zoom-in-95 duration-150 cursor-default"
    >
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search..."
          className="h-8 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-orange-400 focus:outline-none focus:ring-2 focus:ring-orange-100 dark:border-slate-700 dark:bg-slate-950 dark:focus:ring-orange-950/60"
        />
      </div>

      {!q && (
        <div className="mt-2 grid grid-cols-2 border-b border-slate-200 dark:border-slate-800">
          {[
            { id: "Steps", icon: Send },
            { id: "Conditions", icon: GitBranch },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setTab(t.id);
              }}
              className={cn(
                "-mb-px flex items-center justify-center gap-1.5 border-b-2 py-1.5 text-xs font-semibold transition-colors cursor-pointer",
                tab === t.id
                  ? "border-orange-500 text-foreground"
                  : "border-transparent text-slate-400 hover:text-foreground"
              )}
            >
              <t.icon className="h-3.5 w-3.5" /> {t.id}
            </button>
          ))}
        </div>
      )}

      <div className="mt-1.5 max-h-64 space-y-0.5 overflow-y-auto">
        {visible.map((item, i) => {
          const IconComp = item.icon;
          const channel = item.channel || "linkedin";
          const showHeader = !q && (i === 0 || channel !== (visible[i - 1].channel || "linkedin"));
          return (
            <div key={item.id}>
            {showHeader && (
              <div className="px-2 pb-0.5 pt-1 text-[10px] font-medium text-slate-400">
                {channel === "email" ? "Email" : "LinkedIn"}
              </div>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSelect(item.id);
              }}
              className="group flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-slate-50 cursor-pointer dark:hover:bg-slate-800/60"
            >
              <div className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-lg", item.bg)}>
                <IconComp className={cn("h-3.5 w-3.5", item.color)} />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-medium text-foreground group-hover:text-orange-600">{item.title}</div>
                <div className="truncate text-[10px] text-muted-foreground">{item.subtitle}</div>
              </div>
            </button>
            </div>
          );
        })}
        {visible.length === 0 && (
          <div className="px-2 py-4 text-center text-[11px] text-muted-foreground">
            {q
              ? "No matching steps"
              : tab === "Conditions"
              ? "Connection status is already known on this path"
              : "No steps available here"}
          </div>
        )}
      </div>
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

/**
 * What a builder can contain: its step menu, validation and new-step factory.
 * LinkedIn and combined (Email + LinkedIn) campaigns share the same builder UI.
 */
export const LINKEDIN_SEQUENCE_KIND = {
  menuItems: MENU_ITEMS,
  validate: validateSequenceNode,
  makeStep: makeNewStep,
  tags: TAG_HELPERS,
};

function findMenuItem(kind, step) {
  const isEmailStep = step.action_type === "send_email" || step.action_type === "email" || step.channel === "email";
  return (
    kind.menuItems.find((m) => m.id === step.action_type) ||
    (isEmailStep && kind.menuItems.find((m) => m.channel === "email")) ||
    kind.menuItems[0]
  );
}

function str(val) {
  return String(val || "");
}

function getStepId(val) {
  if (!val) return null;
  if (typeof val === "object") return val.id || null;
  return String(val);
}

const PREVIEW_VARIABLES = {
  FIRST_NAME: "Alex",
  COMPANY: "Acme Inc",
  TITLE: "Head of Marketing",
  "First Name": "Alex",
  "Sender Name": "You",
  "Industry/Area": "events",
  Company: "Acme Inc",
  EMAIL: "alex@acme.com",
};

function renderPreviewText(text) {
  return String(text || "")
    .replace(/\{\{\s*([^}]+?)\s*\}\}/g, (m, key) => PREVIEW_VARIABLES[key] ?? m)
    .replace(/\[([A-Z_]+)\]/g, (m, key) => PREVIEW_VARIABLES[key] ?? m);
}


/** Same parent → child resolution the flow canvas uses, as a plain map. */
function buildStepChildren(steps) {
  const ids = steps.map((s, idx) => s.id || `step-${idx}`);
  const idSet = new Set(ids);
  const explicitTargets = new Set();
  steps.forEach((s) => {
    const y = getStepId(s.next_step_yes);
    const n = getStepId(s.next_step_no);
    if (y) explicitTargets.add(y);
    if (n) explicitTargets.add(n);
  });

  const children = new Map();
  steps.forEach((s, idx) => {
    const branchCfg = getBranchConfig(s.action_type);
    const yes = getStepId(s.next_step_yes);
    const no = getStepId(s.next_step_no);
    const entry = { yes: yes && idSet.has(yes) ? yes : null, no: no && idSet.has(no) ? no : null };
    if (!branchCfg.hasBranches && !entry.yes && idx < steps.length - 1 && !explicitTargets.has(ids[idx + 1])) {
      entry.yes = ids[idx + 1];
    }
    children.set(ids[idx], entry);
  });
  return { ids, children };
}

/**
 * Actions that make sense once we know where the lead stands. Re-checking a
 * known connection, or messaging someone who is not connected, is never useful.
 */
function allowedActionsFor(connState, items) {
  const blocked =
    connState === "connected"
      ? ["check_connection", "connection_request"]
      : connState === "not_connected"
      ? ["check_connection", "direct_message"]
      : [];
  return items.filter((m) => !blocked.includes(m.id));
}

function laneConnState(actionType, handle) {
  if (actionType === "check_connection" || actionType === "connection_request" || actionType === "invite") {
    return handle === "connected" || handle === "accepted" ? "connected" : "not_connected";
  }
  return "unknown";
}

function formatDelayShort(step) {
  const d = Number(step.delay_days ?? step.days ?? 0);
  const h = Number(step.delay_hours ?? step.hours ?? 0);
  const m = Number(step.delay_minutes ?? step.minutes ?? 0);
  const parts = [];
  if (d > 0) parts.push(`${d} ${d === 1 ? "day" : "days"}`);
  if (h > 0) parts.push(`${h} ${h === 1 ? "hour" : "hours"}`);
  if (m > 0) parts.push(`${m} min`);
  return parts.join(" ");
}

const FLOW_LINE = "w-px bg-slate-300 dark:bg-slate-700";

function FlowPlus({ menuKey, ctx, connState, onSelect, trailing = true }) {
  const open = ctx.activeMenuKey === menuKey;
  const allowed = allowedActionsFor(connState, ctx.kind.menuItems);
  return (
    <div className="flex flex-col items-center">
      <div className={cn("h-4", FLOW_LINE)} />
      <div className="relative nodrag">
        <button
          type="button"
          title="Add step"
          onClick={(e) => {
            e.stopPropagation();
            if (open) ctx.onCloseMenu();
            else ctx.onOpenMenu(menuKey);
          }}
          className={cn(
            "flex items-center justify-center rounded-full border bg-white text-slate-400 transition-colors cursor-pointer dark:bg-slate-900",
            trailing ? "h-5 w-5" : "h-7 gap-1 px-3 text-[11px] font-semibold text-slate-600 shadow-sm dark:text-slate-300",
            open
              ? "border-orange-400 text-orange-600 ring-2 ring-orange-100 dark:ring-orange-950/60"
              : "border-slate-300 hover:border-orange-400 hover:text-orange-600 dark:border-slate-700"
          )}
        >
          <Plus className="h-3 w-3" />
          {!trailing && "Add step"}
        </button>
        <ActionDropdownMenu
          open={open}
          items={allowed}
          onSelect={(actionId) => {
            onSelect(actionId);
            ctx.onCloseMenu();
          }}
          onClose={ctx.onCloseMenu}
        />
      </div>
      {trailing && <div className={cn("h-4", FLOW_LINE)} />}
    </div>
  );
}

function FlowStepCard({ kind, nodeId, step, idx, selected, onSelect }) {
  const menuItem = findMenuItem(kind, step);
  const IconComp = menuItem.icon;
  const validation = kind.validate(step, idx, []);
  const waitLabel = formatDelayShort(step);
  const isCondition = menuItem.category === "Conditions";
  const frame = cn(
    "w-[300px] rounded-xl border bg-white text-left shadow-sm transition-all cursor-pointer dark:bg-card",
    selected
      ? "border-orange-400 ring-2 ring-orange-100 dark:ring-orange-950/60"
      : validation.isValid
      ? "border-slate-200 hover:border-slate-300 hover:shadow-md dark:border-slate-800"
      : "border-rose-300 dark:border-rose-900"
  );
  const statusIcon = validation.isValid ? (
    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
  ) : (
    <AlertCircle className="h-4 w-4 shrink-0 text-rose-500" />
  );

  if (isCondition) {
    return (
      <button type="button" data-flow-node={nodeId} onClick={onSelect} className={cn(frame, "flex items-center gap-2.5 px-3 py-2.5")}>
        <div className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-lg", menuItem.bg)}>
          <GitBranch className={cn("h-3.5 w-3.5", menuItem.color)} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-medium text-foreground">
            <span className="text-slate-400">{idx + 1}. If</span> in LinkedIn network (1st)
          </div>
          {waitLabel && <div className="text-[11px] text-muted-foreground">after {waitLabel}</div>}
        </div>
        {statusIcon}
      </button>
    );
  }

  const subtitle =
    menuItem.channel === "email" && step.subject
      ? renderPreviewText(step.subject)
      : step.message_text
      ? renderPreviewText(step.message_text)
      : validation.configSummary;
  return (
    <button type="button" data-flow-node={nodeId} onClick={onSelect} className={cn(frame, "overflow-hidden")}>
      <div className="border-b border-slate-100 px-4 py-2 text-xs text-slate-500 dark:border-slate-800">
        {waitLabel ? (
          <>
            Wait for <span className="font-semibold text-orange-600">{waitLabel}</span>
          </>
        ) : (
          <span className="font-semibold text-orange-600">Send immediately</span>
        )}
      </div>
      <div className="flex items-center gap-3 px-4 py-3">
        <div className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg", menuItem.bg)}>
          <IconComp className={cn("h-4 w-4", menuItem.color)} />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-semibold text-foreground">
            <span className="font-normal text-slate-400">{idx + 1}.</span> {menuItem.title}
          </div>
          <div className="truncate text-[11px] text-muted-foreground">{subtitle}</div>
        </div>
        {statusIcon}
      </div>
    </button>
  );
}

/**
 * One vertical run of the sequence. `link` is the parent connection feeding the
 * first node ({ id, handle }), or null when the chain hangs off the trigger.
 */
function FlowChain({ nodeId, ctx, ancestors = new Set(), connState = "unknown", link = null }) {
  const items = [];
  // Ancestors only guard against cycles; rendering stays pure for StrictMode
  const seen = new Set(ancestors);
  let currentId = nodeId;
  let currentLink = link;
  let endedInBranch = false;

  while (currentId && !seen.has(currentId)) {
    seen.add(currentId);
    const idx = ctx.ids.indexOf(currentId);
    if (idx === -1) break;
    const step = ctx.steps[idx];
    const stepKey = step.id || idx;
    const nodeKey = currentId;
    const insertLink = currentLink;

    items.push(
      <FlowPlus
        key={`ins-${nodeKey}`}
        menuKey={`ins_${nodeKey}`}
        ctx={ctx}
        connState={connState}
        onSelect={(actionId) => ctx.insertStep(insertLink, nodeKey, actionId)}
      />
    );
    items.push(
      <FlowStepCard
        key={`card-${nodeKey}`}
        kind={ctx.kind}
        nodeId={nodeKey}
        step={step}
        idx={idx}
        selected={ctx.selectedId === nodeKey}
        onSelect={() => ctx.onSelect(nodeKey)}
      />
    );

    const branchCfg = getBranchConfig(step.action_type);
    const next = ctx.children.get(nodeKey) || {};

    if (branchCfg.hasBranches) {
      const lanes = [
        { side: "left", label: branchCfg.leftLabel, handle: branchCfg.leftHandleId, target: next.yes, pill: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800" },
        { side: "right", label: branchCfg.rightLabel, handle: branchCfg.rightHandleId, target: next.no, pill: "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800" },
      ];
      items.push(
        <div key={`split-${nodeKey}`} className="flex flex-col items-center">
          <div className={cn("h-5", FLOW_LINE)} />
          <div className="flex">
            {lanes.map((lane) => {
              const laneState = laneConnState(step.action_type, lane.handle);
              const laneLink = { id: stepKey, handle: lane.handle };
              return (
                <div key={lane.handle} className="relative flex min-w-[330px] flex-1 basis-0 flex-col items-center px-4">
                  {/* Half-width rail so the two lanes meet under the parent at any lane width */}
                  <div
                    className={cn(
                      "absolute top-0 h-px bg-slate-300 dark:bg-slate-700",
                      lane.side === "left" ? "left-1/2 right-0" : "left-0 right-1/2"
                    )}
                  />
                  <div className={cn("h-3", FLOW_LINE)} />
                  <span className={cn("rounded-full border px-2.5 py-0.5 text-[10px] font-bold", lane.pill)}>
                    {lane.label.charAt(0) + lane.label.slice(1).toLowerCase()}
                  </span>
                  {lane.target ? (
                    <FlowChain nodeId={lane.target} ctx={ctx} ancestors={seen} connState={laneState} link={laneLink} />
                  ) : (
                    <FlowPlus
                      menuKey={`end_${lane.handle}_${stepKey}`}
                      ctx={ctx}
                      connState={laneState}
                      trailing={false}
                      onSelect={(actionId) => ctx.insertStep(laneLink, null, actionId)}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      );
      endedInBranch = true;
      break;
    }

    currentLink = { id: stepKey, handle: "default" };
    currentId = next.yes;
  }

  if (!endedInBranch && currentLink) {
    const endLink = currentLink;
    items.push(
      <FlowPlus
        key={`end-${endLink.id}`}
        menuKey={`end_default_${endLink.id}`}
        ctx={ctx}
        connState={connState}
        trailing={false}
        onSelect={(actionId) => ctx.insertStep(endLink, null, actionId)}
      />
    );
  }

  return <div className="flex flex-col items-center">{items}</div>;
}

function StepEditor({ kind, step, idx, steps, sequenceTimezone, onUpdate, onDelete, onClose }) {
  const textareaRef = useRef(null);
  const menuItem = findMenuItem(kind, step);
  const IconComp = menuItem.icon;
  const validation = kind.validate(step, idx, steps);
  const stepKey = step.id || idx;
  const isInvite = step.action_type === "connection_request" || step.action_type === "invite";
  const isEmail = menuItem.channel === "email";
  const hasText = isEmail || ["connection_request", "invite", "direct_message", "message", "inmail"].includes(step.action_type);
  const showText = hasText && (!isInvite || step.send_note !== false);
  const text = step.message_text || "";

  const delayDays = Number(step.delay_days ?? step.days ?? 0);
  const delayHours = Number(step.delay_hours ?? step.hours ?? 0);
  const delayMinutes = Number(step.delay_minutes ?? step.minutes ?? 0);

  const updateDelay = (field, value) => {
    const parsed = Math.max(0, parseInt(value, 10) || 0);
    const days = field === "days" ? parsed : delayDays;
    const hours = field === "hours" ? Math.min(23, parsed) : delayHours;
    const minutes = field === "minutes" ? Math.min(59, parsed) : delayMinutes;
    onUpdate(stepKey, {
      delay_days: days,
      delay_hours: hours,
      delay_minutes: minutes,
      days,
      hours,
      minutes,
      timezone: sequenceTimezone,
    });
  };

  // Insert at the cursor rather than appending, like lemlist's variable picker
  const insertTag = (tagStr) => {
    const el = textareaRef.current;
    const start = el ? el.selectionStart : text.length;
    const end = el ? el.selectionEnd : text.length;
    const nextText = text.slice(0, start) + tagStr + text.slice(end);
    onUpdate(stepKey, { message_text: nextText });
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      el.setSelectionRange(start + tagStr.length, start + tagStr.length);
    });
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
        <div className="flex items-center gap-3">
          <div className={cn("flex h-10 w-10 items-center justify-center rounded-xl border", menuItem.bg, menuItem.border)}>
            <IconComp className={cn("h-5 w-5", menuItem.color)} />
          </div>
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Step {idx + 1}</div>
            <h3 className="text-sm font-bold text-foreground">{menuItem.title}</h3>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <Button
            size="sm"
            variant="ghost"
            className="h-8 gap-1.5 rounded-lg text-xs text-slate-500 hover:bg-red-50 hover:text-red-600 cursor-pointer"
            onClick={() => onDelete(stepKey)}
          >
            <Trash2 className="h-3.5 w-3.5" /> Delete
          </Button>
          {onClose && (
            <Button
              size="icon"
              variant="ghost"
              title="Close"
              className="h-8 w-8 rounded-lg text-slate-400 hover:text-foreground cursor-pointer"
              onClick={onClose}
            >
              <X className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>

      <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
        {!validation.isValid && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <div>{validation.errors.join(" · ")}</div>
          </div>
        )}

        <section>
          <label className="mb-2 flex items-center gap-1.5 text-xs font-bold text-foreground">
            <Clock className="h-3.5 w-3.5 text-slate-400" /> Wait before this step
          </label>
          <div className="flex flex-wrap items-center gap-2">
            {[
              { field: "days", label: "days", value: delayDays },
              { field: "hours", label: "hours", value: delayHours, max: 23 },
              { field: "minutes", label: "min", value: delayMinutes, max: 59 },
            ].map((f) => (
              <div key={f.field} className="flex items-center gap-1.5">
                <Input
                  type="number"
                  min="0"
                  max={f.max}
                  value={f.value}
                  onChange={(e) => updateDelay(f.field, e.target.value)}
                  className="h-9 w-16 rounded-lg text-center text-sm"
                />
                <span className="text-xs text-muted-foreground">{f.label}</span>
              </div>
            ))}
            <span className="ml-auto flex items-center gap-1 text-[11px] text-muted-foreground">
              <Globe className="h-3 w-3" /> {sequenceTimezone}
            </span>
          </div>
        </section>

        {step.action_type === "check_connection" && (
          <p className="rounded-xl bg-slate-50 p-3 text-xs text-muted-foreground dark:bg-slate-900/60">
            Checks whether the lead is already a 1st-degree connection, then routes them into the
            Connected or Not connected path.
          </p>
        )}

        {isInvite && (
          <section className="space-y-1.5">
            <label className="flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={step.send_note !== false}
                onChange={(e) =>
                  onUpdate(stepKey, { send_note: e.target.checked, message_text: e.target.checked ? step.message_text : "" })
                }
                className="rounded border-slate-300 text-orange-600 focus:ring-orange-500 cursor-pointer"
              />
              Send a note with the invitation
            </label>
            {step.send_note !== false && (
              <p className="text-[11px] text-muted-foreground">
                Only the first 3 connection requests per LinkedIn account each day carry the note. The
                rest are still sent, without one.
              </p>
            )}
          </section>
        )}

        {showText && (
          <section className="space-y-5">
            {isEmail && (
              <div>
                <label className="mb-2 block text-xs font-bold text-foreground">Subject</label>
                <Input
                  value={step.subject || ""}
                  onChange={(e) => onUpdate(stepKey, { subject: e.target.value })}
                  placeholder="Quick question about {{COMPANY}}"
                  className="h-9 rounded-xl text-sm"
                />
              </div>
            )}
            <div>
              <div className="mb-2 flex items-center justify-between">
                <label className="text-xs font-bold text-foreground">{isEmail ? "Email body" : "Message"}</label>
                <span className={cn("text-[11px]", isInvite && text.length > 300 ? "font-bold text-rose-600" : "text-muted-foreground")}>
                  {text.length}
                  {isInvite ? " / 300" : ""}
                </span>
              </div>
              <div className="rounded-xl border border-slate-200 focus-within:border-orange-400 focus-within:ring-2 focus-within:ring-orange-100 dark:border-slate-800 dark:focus-within:ring-orange-950/60">
                <div className="flex flex-wrap items-center gap-1 border-b border-slate-100 px-2 py-1.5 dark:border-slate-800">
                  <span className="mr-1 flex items-center gap-1 text-[10px] font-bold uppercase text-slate-400">
                    <Tag className="h-3 w-3" /> Insert
                  </span>
                  {(kind.tags || TAG_HELPERS).map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => insertTag(`[${tag}]`)}
                      className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 hover:bg-orange-100 hover:text-orange-700 cursor-pointer dark:bg-slate-800 dark:text-slate-300"
                    >
                      {tag.replace("_", " ").toLowerCase()}
                    </button>
                  ))}
                </div>
                <textarea
                  ref={textareaRef}
                  rows={isEmail ? 10 : 7}
                  value={text}
                  onChange={(e) => onUpdate(stepKey, { message_text: e.target.value })}
                  placeholder={step.action_type === "direct_message" || step.action_type === "message" ? "Write your message..." : "Hi {{First Name}}, ..."}
                  className="w-full resize-none rounded-b-xl bg-transparent p-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
                />
              </div>
            </div>

            <div>
              <div className="mb-2 text-xs font-bold text-foreground">Preview</div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-900/60">
                <div className="mb-2 flex items-center gap-2">
                  <div className="flex h-7 w-7 items-center justify-center rounded-full bg-orange-100 text-[11px] font-bold text-orange-700">
                    A
                  </div>
                  <div className="text-[11px] leading-tight">
                    <div className="font-semibold text-foreground">Alex · Acme Inc</div>
                    <div className="text-muted-foreground">{isEmail ? "alex@acme.com" : "Head of Marketing"}</div>
                  </div>
                </div>
                {isEmail && (
                  <div className="mb-2 text-xs text-foreground">
                    <span className="text-muted-foreground">Subject: </span>
                    <span className="font-semibold">{renderPreviewText(step.subject) || "—"}</span>
                  </div>
                )}
                <div className="whitespace-pre-wrap rounded-lg bg-white p-2.5 text-xs leading-relaxed text-foreground shadow-xs dark:bg-slate-950">
                  {text ? renderPreviewText(text) : <span className="text-muted-foreground">Nothing to preview yet</span>}
                </div>
              </div>
            </div>
          </section>
        )}

        {isInvite && step.send_note === false && (
          <p className="rounded-xl bg-slate-50 p-3 text-xs text-muted-foreground dark:bg-slate-900/60">
            The invitation goes out without a note.
          </p>
        )}
      </div>
    </div>
  );
}

function senderName(account) {
  return account.profile_name || account.label || account.linkedin_username || "LinkedIn account";
}

/** Head of the flow: who sends and when, in place of a bare "start" node */
export function SendersCard({ senders, mailboxes, schedule, onEdit }) {
  // Pages that do not load accounts leave `senders` undefined; show a neutral hint then
  const sendersKnown = Array.isArray(senders);
  senders = senders || [];
  const shown = senders.slice(0, 3);
  const showMailboxes = Array.isArray(mailboxes);
  return (
    <button
      type="button"
      onClick={onEdit}
      disabled={!onEdit}
      title={onEdit ? "Change sender accounts or schedule" : undefined}
      className={cn(
        "grid divide-x divide-slate-100 rounded-xl border border-slate-200 bg-white text-left shadow-sm transition-all enabled:cursor-pointer enabled:hover:border-slate-300 enabled:hover:shadow-md dark:divide-slate-800 dark:border-slate-800 dark:bg-card",
        showMailboxes ? "w-[500px] grid-cols-[1fr_1fr_auto]" : "w-[340px] grid-cols-[1fr_auto]"
      )}
    >
      <div className="min-w-0 px-4 py-3">
        <div className="text-[11px] text-slate-400">
          {showMailboxes ? "LinkedIn" : "Sender"}
          {senders.length > 1 && ` (${senders.length})`}
        </div>
        {!sendersKnown ? (
          <div className="mt-1 text-[13px] font-medium text-slate-500">Set in settings</div>
        ) : senders.length === 0 ? (
          <div className="mt-1 text-[13px] font-medium text-rose-600">No account selected</div>
        ) : (
          <div className="mt-1 flex items-center gap-2">
            <div className="flex -space-x-1.5">
              {shown.map((account) => {
                const avatar = account.profile_image_url || account.config?.profile_picture_url || account.config?.avatar_url;
                return avatar ? (
                  <img key={account.id} src={avatar} alt="" className="h-6 w-6 rounded-full border-2 border-white object-cover dark:border-slate-900" />
                ) : (
                  <span
                    key={account.id}
                    className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-orange-100 text-[10px] font-bold text-orange-700 dark:border-slate-900"
                  >
                    {senderName(account).charAt(0).toUpperCase()}
                  </span>
                );
              })}
            </div>
            <span className="truncate text-[13px] font-medium text-foreground">
              {senderName(senders[0])}
              {senders.length > 1 && <span className="text-slate-400"> +{senders.length - 1}</span>}
            </span>
          </div>
        )}
      </div>
      {showMailboxes && (
        <div className="min-w-0 px-4 py-3">
          <div className="text-[11px] text-slate-400">
            Mailbox{mailboxes.length > 1 && ` (${mailboxes.length})`}
          </div>
          {mailboxes.length === 0 ? (
            <div className="mt-1 text-[13px] font-medium text-rose-600">No mailbox selected</div>
          ) : (
            <div className="mt-1 flex items-center gap-2">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-50 dark:bg-blue-950/50">
                <Mail className="h-3.5 w-3.5 text-blue-600" />
              </span>
              <span className="truncate text-[13px] font-medium text-foreground">
                {mailboxes[0].email || mailboxes[0].label || "Mailbox"}
                {mailboxes.length > 1 && <span className="text-slate-400"> +{mailboxes.length - 1}</span>}
              </span>
            </div>
          )}
        </div>
      )}
      <div className="px-4 py-3">
        <div className="text-[11px] text-slate-400">Schedule</div>
        <div className="mt-1 whitespace-nowrap text-[13px] font-medium text-foreground">
          {schedule?.start && schedule?.end ? `${schedule.start} – ${schedule.end}` : "Default schedule"}
        </div>
      </div>
    </button>
  );
}

function SequenceListView({
  kind,
  steps = [],
  sequenceTimezone = "Asia/Kolkata",
  senders,
  mailboxes,
  schedule,
  onEditSenders,
  onAddStep,
  onUpdateStep,
  onDeleteStep,
}) {
  const [activeMenuKey, setActiveMenuKey] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const { ids, children } = useMemo(() => buildStepChildren(steps), [steps]);
  const selectedIdx = ids.indexOf(selectedId);
  const canvasRef = useRef(null);
  const panRef = useRef(null);
  const editorOpen = selectedIdx !== -1;
  const [zoom, setZoom] = useState(1);
  const changeZoom = (delta) => setZoom((z) => Math.min(1.25, Math.max(0.5, Math.round((z + delta) * 100) / 100)));
  const recenter = () => {
    const canvas = canvasRef.current;
    if (canvas) canvas.scrollTo({ left: (canvas.scrollWidth - canvas.clientWidth) / 2, top: 0, behavior: "smooth" });
  };

  // Keep the selected step (or the whole tree) in view whenever the editor
  // opens/closes or the tree changes width.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const card = editorOpen ? canvas.querySelector(`[data-flow-node="${CSS.escape(String(selectedId))}"]`) : null;
      if (card) {
        const c = canvas.getBoundingClientRect();
        const r = card.getBoundingClientRect();
        canvas.scrollTo({
          left: canvas.scrollLeft + (r.left + r.width / 2) - (c.left + c.width / 2),
          top: r.top < c.top || r.bottom > c.bottom ? canvas.scrollTop + r.top - c.top - 80 : canvas.scrollTop,
          behavior: "smooth",
        });
      } else {
        canvas.scrollTo({ left: (canvas.scrollWidth - canvas.clientWidth) / 2, behavior: "smooth" });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [editorOpen, selectedId, steps.length, zoom]);

  // Drag empty canvas to pan, like the flow view
  const handlePanStart = (e) => {
    if (e.button !== 0 || e.target.closest("button, input, textarea")) return;
    const canvas = canvasRef.current;
    panRef.current = { x: e.clientX, y: e.clientY, left: canvas.scrollLeft, top: canvas.scrollTop, moved: false };
    const onMove = (ev) => {
      const pan = panRef.current;
      if (!pan) return;
      if (Math.abs(ev.clientX - pan.x) + Math.abs(ev.clientY - pan.y) > 3) pan.moved = true;
      canvas.scrollLeft = pan.left - (ev.clientX - pan.x);
      canvas.scrollTop = pan.top - (ev.clientY - pan.y);
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      // Let the click that ends a drag through, but mark it so it does not deselect
      setTimeout(() => (panRef.current = null), 0);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  // Adds a step under `link` (or before step 1 when link is null), re-pointing
  // `childId` so it now follows the new step.
  const insertStep = useCallback(
    (link, childId, actionId) => {
      const newStep = kind.makeStep(actionId);
      if (childId) newStep.next_step_yes = childId;
      if (!link) {
        onAddStep?.(newStep, 0);
      } else {
        const h = str(link.handle).toLowerCase();
        const isNo = h === "not_connected" || h === "pending" || h === "ignored" || h === "no";
        onUpdateStep?.(link.id, isNo ? { next_step_no: newStep.id } : { next_step_yes: newStep.id });
        onAddStep?.(newStep);
      }
      setSelectedId(newStep.id);
    },
    [kind, onAddStep, onUpdateStep]
  );

  const ctx = {
    kind,
    steps,
    ids,
    children,
    selectedId: selectedIdx !== -1 ? selectedId : null,
    onSelect: setSelectedId,
    activeMenuKey,
    onOpenMenu: setActiveMenuKey,
    onCloseMenu: () => setActiveMenuKey(null),
    insertStep,
  };

  // Steps not reachable from step 1 are drawn as their own columns
  const reachable = new Set();
  const stack = steps.length ? [ids[0]] : [];
  while (stack.length) {
    const id = stack.pop();
    if (!id || reachable.has(id)) continue;
    reachable.add(id);
    const next = children.get(id) || {};
    stack.push(next.yes, next.no);
  }
  const orphanTargets = new Set();
  ids.forEach((id) => {
    if (reachable.has(id)) return;
    const next = children.get(id) || {};
    if (next.yes) orphanTargets.add(next.yes);
    if (next.no) orphanTargets.add(next.no);
  });
  const orphanRoots = ids.filter((id) => !reachable.has(id) && !orphanTargets.has(id));

  return (
    <div className="flex h-full">
      <div className="relative min-w-0 flex-1">
      <div
        ref={canvasRef}
        className="absolute inset-0 cursor-grab overflow-auto bg-slate-50/60 active:cursor-grabbing dark:bg-slate-950/40"
        style={{ backgroundImage: "radial-gradient(#cbd5e1 1px, transparent 1px)", backgroundSize: "20px 20px" }}
        onMouseDown={handlePanStart}
        onClick={(e) => {
          if (panRef.current?.moved || e.target.closest("button")) return;
          setSelectedId(null);
        }}
      >
        <div className="flex w-max min-w-full justify-center gap-16 px-10 pb-72 pt-8" style={{ zoom }}>
          <div className="flex flex-col items-center">
            <SendersCard senders={senders} mailboxes={mailboxes} schedule={schedule} onEdit={onEditSenders} />
            {steps.length === 0 ? (
              <FlowPlus
                menuKey="start"
                ctx={ctx}
                connState="unknown"
                trailing={false}
                onSelect={(actionId) => insertStep(null, null, actionId)}
              />
            ) : (
              <FlowChain nodeId={ids[0]} ctx={ctx} />
            )}
            {steps.length === 0 && (
              <p className="mt-4 max-w-[260px] text-center text-xs text-muted-foreground">
                Click + to add your first step: check the connection, send an invitation, a message
                or an InMail.
              </p>
            )}
          </div>

          {orphanRoots.length > 0 && (
            <div className="flex flex-col items-center gap-2">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Not linked to the flow</div>
              {orphanRoots.map((id) => (
                <FlowChain key={id} nodeId={id} ctx={ctx} />
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="absolute bottom-4 left-4 flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-md dark:border-slate-800 dark:bg-slate-900">
        {[
          { title: "Zoom in", icon: ZoomIn, onClick: () => changeZoom(0.1) },
          { title: "Zoom out", icon: ZoomOut, onClick: () => changeZoom(-0.1) },
          {
            title: "Reset zoom & center",
            icon: LocateFixed,
            onClick: () => {
              setZoom(1);
              recenter();
            },
          },
        ].map((c) => (
          <button
            key={c.title}
            type="button"
            title={c.title}
            onClick={c.onClick}
            className="flex h-9 w-9 items-center justify-center text-slate-500 hover:bg-slate-50 hover:text-foreground cursor-pointer dark:hover:bg-slate-800"
          >
            <c.icon className="h-4 w-4" />
          </button>
        ))}
      </div>
      </div>

      {selectedIdx !== -1 && (
        <div className="w-[420px] shrink-0 border-l border-slate-200 bg-white dark:border-slate-800 dark:bg-card">
          <StepEditor
            kind={kind}
            key={ids[selectedIdx]}
            step={steps[selectedIdx]}
            idx={selectedIdx}
            steps={steps}
            sequenceTimezone={sequenceTimezone}
            onUpdate={(id, updates) => onUpdateStep?.(id, updates)}
            onDelete={(id) => {
              onDeleteStep?.(id);
              setSelectedId(null);
            }}
            onClose={() => setSelectedId(null)}
          />
        </div>
      )}
    </div>
  );
}

/** Lemlist-style vertical builder; `kind` decides which steps it offers. */
export function SequenceBuilder({ kind, ...props }) {
  const steps = props.steps || [];
  const errorCount = steps.filter((s, idx) => !kind.validate(s, idx, steps).isValid).length;

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3 text-xs">
        <span className="font-bold text-foreground">
          {steps.length} {steps.length === 1 ? "step" : "steps"}
        </span>
        {errorCount === 0 ? (
          <span className="flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400">
            <ShieldCheck className="h-3.5 w-3.5" /> Ready to launch
          </span>
        ) : (
          <span className="flex items-center gap-1 font-semibold text-rose-600 dark:text-rose-400">
            <AlertCircle className="h-3.5 w-3.5" /> {errorCount} {errorCount === 1 ? "step needs" : "steps need"} attention
          </span>
        )}
      </div>

      <div className="h-[calc(100vh-340px)] min-h-[480px] overflow-hidden rounded-3xl border border-slate-200/90 shadow-xs dark:border-slate-800">
        <SequenceListView kind={kind} {...props} />
      </div>
    </div>
  );
}

export function LinkedInSequenceFlowCanvas(props) {
  return <SequenceBuilder kind={LINKEDIN_SEQUENCE_KIND} {...props} />;
}
