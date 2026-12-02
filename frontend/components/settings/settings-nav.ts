import type { LucideIcon } from "lucide-react";
import {
  User,
  MessageSquare,
  Settings as SettingsIcon,
  Users,
  CreditCard,
  Tag,
  Target,
  CircleDot,
  FileText,
  Lock,
  Plug,
  Globe,
  Mail,
  MailX,
  Bell,
  Code2,
  Layers,
  Building2,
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

export const SETTINGS_NAV_GROUPS: SettingsNavGroup[] = [
  {
    id: "personal",
    label: "Personal",
    sections: [
      {
        id: "account",
        label: "Account",
        items: [
          {
            id: "profile",
            label: "Profile",
            icon: User,
            path: "/settings/profile",
          },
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
  {
    id: "workspace",
    label: "Workspace",
    sections: [
      {
        id: "general",
        label: "Organization",
        items: [
          {
            id: "general",
            label: "General",
            icon: SettingsIcon,
            path: "/settings/general",
            relatedPaths: [
              "/settings/general",
              "/email-signature",
              "/email-signature/editor",
            ],
          },
          {
            id: "company-profile",
            label: "Company profile",
            icon: Building2,
            path: "/settings/company-profile",
          },
          {
            id: "icp",
            label: "Ideal customer profiles",
            icon: Target,
            path: "/settings/icp",
          },
          {
            id: "team",
            label: "Teams",
            icon: Users,
            path: "/settings/team",
            teamOnly: true,
          },
          {
            id: "roles-permissions",
            label: "Roles & Permissions",
            icon: Lock,
            path: "/settings/roles-permissions",
            adminOnly: true,
            teamOnly: true,
          },
        ],
      },
      {
        id: "billing",
        label: "Billing",
        items: [
          {
            id: "plans",
            label: "Plans",
            icon: Layers,
            path: "/settings/plans",
          },
          {
            id: "billing",
            label: "Billing",
            icon: CreditCard,
            path: "/settings/billing",
            adminOnly: true,
          },
        ],
      },
      {
        id: "data",
        label: "Data model",
        items: [
          { id: "tags", label: "Tags", icon: Tag, path: "/settings/tags" },
          {
            id: "lead-statuses",
            label: "Prospect statuses",
            icon: CircleDot,
            path: "/settings/lead-statuses",
            teamOnly: true,
          },
          {
            id: "custom-fields",
            label: "Custom Fields",
            icon: FileText,
            path: "/settings/custom-fields",
          },
        ],
      },
      {
        id: "content",
        label: "Content",
        items: [
          {
            id: "email-templates",
            label: "Email Templates",
            icon: Mail,
            path: "/settings/email-templates",
            teamOnly: true,
          },
          {
            id: "email-unsubscribes",
            label: "Unsubscribed emails",
            icon: MailX,
            path: "/settings/email-unsubscribes",
            adminOnly: true,
            teamOnly: true,
          },
          {
            id: "domains",
            label: "Public domains",
            icon: Globe,
            path: "/settings/domains",
            adminOnly: true,
            teamOnly: true,
          },
        ],
      },
      {
        id: "integrations",
        label: "Integrations",
        items: [
          {
            id: "integrations",
            label: "Integrations",
            icon: Plug,
            path: "/settings/integrations",
          },
          {
            id: "developers",
            label: "Developers",
            icon: Code2,
            path: "/settings/developers",
            adminOnly: true,
            teamOnly: true,
          },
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
