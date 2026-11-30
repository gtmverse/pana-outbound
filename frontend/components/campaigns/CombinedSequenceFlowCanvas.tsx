// @ts-nocheck
import {
  UserPlus,
  MessageSquare,
  Mail,
  UserCheck,
  Linkedin,
} from "lucide-react";
import { SequenceBuilder } from "@/components/linkedin-campaigns/LinkedInSequenceFlowCanvas";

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
    id: "send_email",
    category: "Steps",
    channel: "email",
    title: "Send Email",
    subtitle: "Deliver personalized outreach email",
    icon: Mail,
    channelLabel: "EMAIL",
    color: "text-blue-600 dark:text-blue-400",
    bg: "bg-blue-50 dark:bg-blue-950/50",
    border: "border-blue-200 dark:border-blue-800/80",
    badgeBg: "bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300",
  },
  {
    id: "check_connection",
    category: "Conditions",
    channel: "linkedin",
    title: "Check Connection",
    subtitle: "Verify 1st-degree profile connection status",
    icon: UserCheck,
    channelLabel: "LINKEDIN",
    color: "text-teal-600 dark:text-teal-400",
    bg: "bg-teal-50 dark:bg-teal-950/50",
    border: "border-teal-200 dark:border-teal-800/80",
    badgeBg: "bg-teal-100 text-teal-700 dark:bg-teal-950 dark:text-teal-300",
  },
  {
    id: "connection_request",
    category: "Steps",
    channel: "linkedin",
    title: "Connection Request",
    subtitle: "Send LinkedIn invitation with optional note",
    icon: UserPlus,
    channelLabel: "LINKEDIN",
    color: "text-violet-600 dark:text-violet-400",
    bg: "bg-violet-50 dark:bg-violet-950/50",
    border: "border-violet-200 dark:border-violet-800/80",
    badgeBg: "bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300",
  },
  {
    id: "direct_message",
    category: "Steps",
    channel: "linkedin",
    title: "Direct Message",
    subtitle: "Send 1st-degree LinkedIn direct message",
    icon: MessageSquare,
    channelLabel: "LINKEDIN",
    color: "text-indigo-600 dark:text-indigo-400",
    bg: "bg-indigo-50 dark:bg-indigo-950/50",
    border: "border-indigo-200 dark:border-indigo-800/80",
    badgeBg: "bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300",
  },
  {
    id: "inmail",
    category: "Steps",
    channel: "linkedin",
    title: "InMail",
    subtitle: "Send Sales Navigator InMail message",
    icon: Linkedin,
    channelLabel: "LINKEDIN",
    color: "text-amber-600 dark:text-amber-400",
    bg: "bg-amber-50 dark:bg-amber-950/50",
    border: "border-amber-200 dark:border-amber-800/80",
    badgeBg: "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
  },
];

const TAG_HELPERS = ["FIRST_NAME", "COMPANY", "TITLE", "EMAIL"];

export function isEmailAction(actionType, channel) {
  return actionType === "send_email" || actionType === "email" || channel === "email";
}

/** Perform complete client-side node validation for multichannel steps */
export function validateCombinedNode(step, idx, allSteps = []) {
  const errors = [];
  const warnings = [];

  const stepTz = step.timezone || "Asia/Kolkata";
  if (stepTz && !SUPPORTED_TIMEZONES.some((tz) => tz.value === stepTz)) {
    errors.push(`Invalid timezone: ${stepTz}`);
  }

  // Validate action type
  const isSupportedAction = [
    "send_email",
    "email",
    "check_connection",
    "connection_request",
    "invite",
    "direct_message",
    "message",
    "inmail",
    "condition",
    "wait",
    "delay",
  ].includes(step.action_type);

  if (!isSupportedAction) {
    errors.push(`Unsupported action type: ${step.action_type}`);
  }

  // Content requirements
  if (isEmailAction(step.action_type, step.channel)) {
    if (!step.subject || !step.subject.trim()) {
      errors.push("Email subject is required");
    }
    if (!step.message_text && !step.body_html) {
      errors.push("Email body content is required");
    }
  } else if (["direct_message", "message", "inmail"].includes(step.action_type)) {
    if (!step.message_text || !step.message_text.trim()) {
      errors.push("Message content is required for DMs & InMails");
    }
  } else if (step.action_type === "connection_request" || step.action_type === "invite") {
    if (step.message_text && step.message_text.length > 300) {
      errors.push("Connection request notes cannot exceed 300 characters");
    }
  }

  const isValid = errors.length === 0;

  let configSummary = "";
  if (isEmailAction(step.action_type, step.channel)) {
    configSummary = step.subject ? `Subject: "${step.subject.substring(0, 26)}..."` : "Draft email";
  } else if (step.action_type === "check_connection") {
    configSummary = "Check 1st-degree LinkedIn status";
  } else if (step.action_type === "connection_request" || step.action_type === "invite") {
    configSummary =
      step.send_note !== false && step.message_text
        ? `Invite with note (${step.message_text.length} chars)`
        : "Invite without note";
  } else if (step.action_type === "inmail") {
    configSummary = step.message_text ? `InMail: "${step.message_text.substring(0, 26)}..."` : "InMail copy";
  } else {
    configSummary = step.message_text ? `DM: "${step.message_text.substring(0, 26)}..."` : "DM copy";
  }

  return {
    isValid,
    errors,
    warnings,
    statusLabel: isValid ? "Configured & Ready" : "Requires Configuration",
    configSummary,
  };
}

export function makeNewCombinedStep(actionId) {
  const isEmail = actionId === "send_email" || actionId === "email";
  return {
    id: `step_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    action_type: actionId,
    channel: isEmail ? "email" : "linkedin",
    delay_days: isEmail ? 1 : 0,
    delay_hours: 0,
    delay_minutes: 0,
    subject: isEmail ? "Quick question regarding {{Company}}" : "",
    message_text: isEmail
      ? `Hi {{FIRST_NAME}},\n\nI noticed your work at {{COMPANY}} and wanted to reach out.\nWould love to connect and share some insights.\n\nBest,\nYour Name`
      : actionId === "connection_request" || actionId === "invite"
      ? `Hi {{FIRST_NAME}},\nI came across your profile and thought it would be great to connect. Looking forward to staying in touch!`
      : actionId === "direct_message" || actionId === "message"
      ? "Thanks for connecting, {{FIRST_NAME}}!"
      : actionId === "inmail"
      ? `Hi {{FIRST_NAME}},\nI came across your profile at {{COMPANY}} and thought it would be great to connect.\nBest,\nYour Name`
      : "",
    send_note: true,
    accepted_steps: [],
    ignored_steps: [],
    is_enabled: true,
  };
}

const COMBINED_SEQUENCE_KIND = {
  menuItems: MENU_ITEMS,
  validate: validateCombinedNode,
  makeStep: makeNewCombinedStep,
  tags: TAG_HELPERS,
};

/** Email + LinkedIn campaigns use the same lemlist-style builder as LinkedIn ones. */
export function CombinedSequenceFlowCanvas(props) {
  return <SequenceBuilder kind={COMBINED_SEQUENCE_KIND} {...props} />;
}
