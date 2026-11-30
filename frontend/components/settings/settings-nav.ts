import type { LucideIcon } from "lucide-react";
import {
  User,
  MessageSquare,
  Settings as SettingsIcon,
  Users,
  CircleDollarSign,
  CreditCard,
  Tag,
  Target,
  Type,
  CircleDot,
  FileText,
  Lock,
  Plug,
  Globe,
  LayoutTemplate,
  PanelsTopLeft,
  Mail,
  MailX,
  Bell,
  Code2,
  Wallet,
  Store,
  Layers,
  Building2,
  CalendarRange,
  Wallpaper,
  QrCode,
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

import { isIcpProfilesUiEnabled } from "@/lib/icpProfilesFeature";

const feedbackUrl = process.env.NEXT_PUBLIC_FEEDBACK_URL;
const icpProfilesEnabled = isIcpProfilesUiEnabled();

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
              "/business-card",
              "/business-card/editor",
              "/email-signature",
              "/email-signature/editor",
              "/virtual-backgrounds",
              "/virtual-backgrounds/editor",
              "/qr-code",
              "/qr-code/editor",
            ],
          },
          ...(icpProfilesEnabled
            ? [
                {
                  id: "company-profile",
                  label: "Company profile",
                  icon: Building2,
                  path: "/settings/company-profile",
                  teamOnly: true,
                },
                {
                  id: "icp",
                  label: "Ideal customer profiles",
                  icon: Target,
                  path: "/settings/icp",
                  teamOnly: true,
                },
                {
                  id: "event-preferences",
                  label: "Event preferences",
                  icon: CalendarRange,
                  path: "/settings/event-preferences",
                  adminOnly: true,
                  teamOnly: true,
                },
              ]
            : [
                {
                  id: "icp",
                  label: "ICP",
                  icon: Target,
                  path: "/settings/icp",
                  adminOnly: true,
                  teamOnly: true,
                },
              ]),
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
            id: "objectives",
            label: "Objectives",
            icon: Target,
            path: "/settings/objectives",
            relatedPaths: ["/settings/key-results"],
            teamOnly: true,
          },
          {
            id: "types",
            label: "Event Types",
            icon: Type,
            path: "/settings/types",
            relatedPaths: ["/settings/sub-types"],
            teamOnly: true,
          },
          {
            id: "lead-statuses",
            label: "Lead Statuses",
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
          {
            id: "currencies",
            label: "Currencies",
            icon: CircleDollarSign,
            path: "/settings/currencies",
            adminOnly: true,
            teamOnly: true,
          },
          {
            id: "expense-categories",
            label: "Expense Categories",
            icon: Wallet,
            path: "/settings/expense-categories",
          },
          {
            id: "activity-types",
            label: "Activity Types",
            icon: Store,
            path: "/settings/activity-types",
            teamOnly: true,
          },
        ],
      },
      {
        id: "content",
        label: "Content",
        items: [
          {
            id: "forms",
            label: "Forms",
            icon: LayoutTemplate,
            path: "/settings/forms",
            teamOnly: true,
          },
          {
            id: "landing-pages",
            label: "Landing pages",
            icon: PanelsTopLeft,
            path: "/settings/landing-pages",
            teamOnly: true,
          },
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
  "/settings/expense-categories",
  "/settings/tags",
  "/settings/custom-fields",
  "/settings/plans",
  "/settings/billing",
  "/business-card",
  "/email-signature",
  "/virtual-backgrounds",
  "/qr-code",
];

export function isIndividualSettingsPath(path: string) {
  const base = (path.split("?")[0] || "").replace(/\/$/, "") || "/";
  if (base === "/settings") return true;
  return INDIVIDUAL_SETTINGS_PREFIXES.some(
    (prefix) => base === prefix || base.startsWith(`${prefix}/`),
  );
}
