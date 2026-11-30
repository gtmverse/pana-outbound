/**
 * User-facing copy for workspace invitation flows.
 * Maps backend `code` values to titles, descriptions, and CTAs.
 */

export const INVITE_ERROR_CODES = {
  TOKEN_REQUIRED: "INVITE_TOKEN_REQUIRED",
  NOT_FOUND: "INVITE_NOT_FOUND",
  ALREADY_USED: "INVITE_ALREADY_USED",
  ALREADY_MEMBER: "INVITE_ALREADY_MEMBER",
  EMAIL_MISMATCH: "INVITE_EMAIL_MISMATCH",
  NO_EMAIL: "INVITE_NO_EMAIL",
  USER_ALREADY_EXISTS: "USER_ALREADY_EXISTS",
  WORKSPACE_SCHEDULED_FOR_DELETION: "WORKSPACE_SCHEDULED_FOR_DELETION",
  SEAT_LIMIT_REACHED: "INVITE_SEAT_LIMIT_REACHED",
};

const DEFAULT_ERROR_COPY = {
  title: "Something went wrong",
  description:
    "We couldn't process this invitation. Try again or ask your workspace admin for a new link.",
  primaryAction: { label: "Sign in", href: "/login" },
  secondaryAction: null,
};

const ERROR_COPY = {
  [INVITE_ERROR_CODES.TOKEN_REQUIRED]: {
    title: "Missing invitation link",
    description:
      "This page needs a valid invitation token. Open the link from your invitation email.",
    primaryAction: { label: "Sign in", href: "/login" },
    secondaryAction: null,
  },
  [INVITE_ERROR_CODES.NOT_FOUND]: {
    title: "Invitation link isn't valid",
    description:
      "This link may be incorrect, expired, or no longer available. Ask your workspace admin to send a new invite.",
    primaryAction: { label: "Sign in", href: "/login" },
    secondaryAction: null,
  },
  [INVITE_ERROR_CODES.ALREADY_USED]: {
    title: "Invitation already used",
    description:
      "This invitation has already been accepted or is no longer valid. Sign in to open your workspace.",
    primaryAction: { label: "Sign in", href: "/login" },
    secondaryAction: null,
  },
  [INVITE_ERROR_CODES.ALREADY_MEMBER]: {
    title: "You're already a member",
    description:
      "Your account already has access to this workspace. Sign in to open it.",
    primaryAction: { label: "Sign in", href: "/login" },
    secondaryAction: null,
  },
  [INVITE_ERROR_CODES.EMAIL_MISMATCH]: {
    title: "Wrong account for this invite",
    description:
      "This invitation was sent to a different email address. Sign in with the invited email to accept.",
    primaryAction: { label: "Sign in", href: "/login" },
    secondaryAction: null,
  },
  [INVITE_ERROR_CODES.NO_EMAIL]: {
    title: "Invitation is incomplete",
    description:
      "This invitation is missing an email address. Ask your workspace admin to send a new invite.",
    primaryAction: { label: "Sign in", href: "/login" },
    secondaryAction: null,
  },
  [INVITE_ERROR_CODES.USER_ALREADY_EXISTS]: {
    title: "Account already exists",
    description:
      "An account already exists for this email. Sign in to accept the invitation.",
    primaryAction: { label: "Sign in", href: "/login" },
    secondaryAction: null,
  },
  [INVITE_ERROR_CODES.SEAT_LIMIT_REACHED]: {
    title: "No seats available",
    description:
      "This workspace has used all the seats on its plan. Ask an admin to upgrade the plan or free up a seat, then open this link again.",
    primaryAction: { label: "Sign in", href: "/login" },
    secondaryAction: null,
  },
  [INVITE_ERROR_CODES.WORKSPACE_SCHEDULED_FOR_DELETION]: {
    title: "Workspace unavailable",
    description:
      "This workspace is no longer accepting new members. Contact your workspace admin if you need help.",
    primaryAction: { label: "Sign in", href: "/login" },
    secondaryAction: null,
  },
};

/**
 * @param {{ code?: string, message?: string, invitedEmail?: string, workspaceId?: string }} opts
 */
export function resolveInviteErrorCopy(opts = {}) {
  const code = opts.code || "";
  const base = ERROR_COPY[code] || DEFAULT_ERROR_COPY;
  const description = opts.message?.trim() || base.description;

  let primaryAction = { ...base.primaryAction };
  if (
    code === INVITE_ERROR_CODES.ALREADY_MEMBER &&
    opts.workspaceId &&
    typeof window !== "undefined"
  ) {
    primaryAction = {
      label: "Open workspace",
      href: `/events/${opts.workspaceId}/dashboard`,
    };
  }

  if (code === INVITE_ERROR_CODES.EMAIL_MISMATCH && opts.invitedEmail) {
    return {
      ...base,
      description: `This invitation was sent to ${opts.invitedEmail}. Sign in with that email to accept.`,
      primaryAction,
    };
  }

  return {
    ...base,
    description,
    primaryAction,
    secondaryAction: base.secondaryAction,
  };
}

export function resolveInviteInlineError(err) {
  const code = err?.code || "";
  const copy = resolveInviteErrorCopy({
    code,
    message: err?.message,
    invitedEmail: err?.details?.invited_email || err?.invited_email,
    workspaceId: err?.details?.workspace_id || err?.workspace_id,
  });
  return copy.description;
}
