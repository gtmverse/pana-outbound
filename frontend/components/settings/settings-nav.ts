import type { LucideIcon } from "lucide-react";
import {
  User,
  MessageSquare,
  Settings as SettingsIcon,
  Users,
  Target,
  Mail,
  MailX,
  Bell,
  Layers,
  Building2,
  Sparkles,
} from "lucide-react";

export type SettingsNavItem = {
  id: string;
  label: string;
  icon: LucideIcon;
  path: string;
  /** Additional settings paths that should highlight this nav item (e.g. sub-tabs). */
  relatedPaths?: string[];
  adminOnly?: boolean;
  /** Hidden on the individual plan. */
  teamOnly?: boolean;
  externalUrl?: string;
};

export type SettingsNavSection = {
  id: string;
  label: string;
  items: SettingsNavItem[];
};

export type SettingsNavGroup = {
  id: string;
  label: string;
  sections: SettingsNavSection[];
};

const feedbackUrl = process.env.NEXT_PUBLIC_FEEDBACK_URL;

/**
 * Kept deliberately short: the agent does the work, so settings only cover what
 * it needs from you. Older pages (tags, custom fields, templates, roles,
 * developers, …) still open by URL but are not listed.
 */
export const SETTINGS_NAV_GROUPS: SettingsNavGroup[] = [
  {
    id: "agent",
    label: "Agent",
    sections: [
      {
        id: "agent",
        label: "Agent",
        items: [
          { id: "agent", label: "Agent behaviour", icon: Sparkles, path: "/settings/agent" },
          { id: "company-profile", label: "Company & offer", icon: Building2, path: "/settings/company-profile" },
          { id: "icp", label: "Targeting", icon: Target, path: "/settings/icp" },
          { id: "integrations", label: "Mailboxes", icon: Mail, path: "/settings/integrations" },
          {
            id: "email-unsubscribes",
            label: "Do-not-contact",
            icon: MailX,
            path: "/settings/email-unsubscribes",
            adminOnly: true,
          },
        ],
      },
    ],
  },
  {
    id: "workspace",
    label: "Workspace",
    sections: [
      {
        id: "workspace",
        label: "Workspace",
        items: [
          {
            id: "general",
            label: "General",
            icon: SettingsIcon,
            path: "/settings/general",
            relatedPaths: ["/settings/general", "/email-signature", "/email-signature/editor"],
          },
          {
            id: "team",
            label: "Team",
            icon: Users,
            path: "/settings/team",
            relatedPaths: ["/settings/team", "/settings/roles-permissions"],
            teamOnly: true,
          },
          {
            id: "plans",
            label: "Plan & credits",
            icon: Layers,
            path: "/settings/plans",
            relatedPaths: ["/settings/plans", "/settings/billing"],
          },
        ],
      },
    ],
  },
  {
    id: "personal",
    label: "You",
    sections: [
      {
        id: "account",
        label: "You",
        items: [
          { id: "profile", label: "Profile", icon: User, path: "/settings/profile" },
          {
            id: "notifications",
            label: "Notifications",
            icon: Bell,
            path: "/settings/notifications",
            teamOnly: true,
          },
          ...(feedbackUrl
            ? [
                {
                  id: "feedback",
                  label: "Feedback",
                  icon: MessageSquare,
                  path: "/settings/feedback-external",
                  externalUrl: feedbackUrl,
                },
              ]
            : []),
        ],
      },
    ],
  },
];

export function flattenSettingsNav(groups: SettingsNavGroup[]): SettingsNavItem[] {
  return groups.flatMap((g) => g.sections.flatMap((s) => s.items));
}

/** Settings an individual workspace can open. Everything else is team-only. */
const INDIVIDUAL_SETTINGS_PREFIXES = [
  "/settings/agent",
  "/settings/profile",
  "/settings/general",
  "/settings/team",
  "/settings/integrations",
  "/settings/tags",
  "/settings/custom-fields",
  "/settings/plans",
  "/settings/billing",
  "/settings/company-profile",
  "/settings/icp",
  "/email-signature",
];

export function isIndividualSettingsPath(path: string) {
  const base = (path.split("?")[0] || "").replace(/\/$/, "") || "/";
  if (base === "/settings") return true;
  return INDIVIDUAL_SETTINGS_PREFIXES.some(
    (prefix) => base === prefix || base.startsWith(`${prefix}/`),
  );
}
