import { useCallback, type ComponentType, type MouseEvent } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/router";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { SectionLoader } from "@/components/ui/loader";
import { ThemeToggle } from "@/components/theme-toggle";
import { SettingsModalContext, SettingsNav } from "@/components/settings/settings-layout";
import {
  DEFAULT_SETTINGS_SECTION,
  closeSettings,
  currentSettingsSection,
  openSettings,
  parseSettingsHref,
} from "@/lib/settingsModal";

const loading = () => <SectionLoader className="py-16" />;

/** Each settings page, loaded when its section first opens. */
const SECTIONS: Record<string, ComponentType> = {
  agent: dynamic(() => import("@/pages/w/[workspaceId]/settings/agent"), { loading }),
  appearance: dynamic(() => import("@/pages/w/[workspaceId]/settings/appearance"), { loading }),
  "audit-logs": dynamic(() => import("@/pages/w/[workspaceId]/settings/audit-logs"), { loading }),
  "automation-rules": dynamic(() => import("@/pages/w/[workspaceId]/settings/automation-rules"), { loading }),
  branding: dynamic(() => import("@/pages/w/[workspaceId]/settings/branding"), { loading }),
  "company-profile": dynamic(() => import("@/pages/w/[workspaceId]/settings/company-profile"), { loading }),
  "custom-fields": dynamic(() => import("@/pages/w/[workspaceId]/settings/custom-fields"), { loading }),
  developers: dynamic(() => import("@/pages/w/[workspaceId]/settings/developers"), { loading }),
  "email-calendar": dynamic(() => import("@/pages/w/[workspaceId]/settings/email-calendar"), { loading }),
  "email-templates": dynamic(() => import("@/pages/w/[workspaceId]/settings/email-templates"), { loading }),
  "email-unsubscribes": dynamic(() => import("@/pages/w/[workspaceId]/settings/email-unsubscribes"), { loading }),
  general: dynamic(() => import("@/pages/w/[workspaceId]/settings/general"), { loading }),
  icp: dynamic(() => import("@/pages/w/[workspaceId]/settings/icp"), { loading }),
  "import-export": dynamic(() => import("@/pages/w/[workspaceId]/settings/import-export"), { loading }),
  integrations: dynamic(() => import("@/pages/w/[workspaceId]/settings/integrations"), { loading }),
  "integrations/chili-piper": dynamic(() => import("@/pages/w/[workspaceId]/settings/integrations/chili-piper"), { loading }),
  "lead-sources": dynamic(() => import("@/pages/w/[workspaceId]/settings/lead-sources"), { loading }),
  "lead-statuses": dynamic(() => import("@/pages/w/[workspaceId]/settings/lead-statuses"), { loading }),
  notifications: dynamic(() => import("@/pages/w/[workspaceId]/settings/notifications"), { loading }),
  "object-manager": dynamic(() => import("@/pages/w/[workspaceId]/settings/object-manager"), { loading }),
  plans: dynamic(() => import("@/pages/w/[workspaceId]/settings/plans"), { loading }),
  profile: dynamic(() => import("@/pages/w/[workspaceId]/settings/profile"), { loading }),
  "roles-permissions": dynamic(() => import("@/pages/w/[workspaceId]/settings/roles-permissions"), { loading }),
  security: dynamic(() => import("@/pages/w/[workspaceId]/settings/security"), { loading }),
  tags: dynamic(() => import("@/pages/w/[workspaceId]/settings/tags"), { loading }),
  team: dynamic(() => import("@/pages/w/[workspaceId]/settings/team"), { loading }),
};

/**
 * Click handler for the app shell: a link to a settings route opens the popup
 * over the current page instead of leaving it. Links that open a new tab, or
 * point at another workspace, are left alone.
 */
export function useSettingsLinkInterceptor() {
  const router = useRouter();
  return useCallback(
    (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = (event.target as HTMLElement | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!anchor || (anchor.target && anchor.target !== "_self") || anchor.hasAttribute("download")) return;
      const parsed = parseSettingsHref(anchor.getAttribute("href") || "");
      const ws = router.query.workspaceId;
      if (!parsed || parsed.workspaceId !== (Array.isArray(ws) ? ws[0] : ws)) return;
      event.preventDefault();
      event.stopPropagation();
      void openSettings(router, parsed.section, parsed.query);
    },
    [router],
  );
}

/** The settings popup, open while the URL carries ?settings=<section>. */
export function SettingsModal() {
  const router = useRouter();
  const requested = currentSettingsSection(router);
  const section = requested && SECTIONS[requested] ? requested : requested ? DEFAULT_SETTINGS_SECTION : null;
  const Page = section ? SECTIONS[section] : null;

  return (
    <DialogPrimitive.Root
      open={Page != null}
      onOpenChange={(open) => {
        if (!open) void closeSettings(router);
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/40 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-white text-foreground shadow-2xl outline-none dark:bg-background md:inset-auto md:left-1/2 md:top-1/2 md:h-[min(88vh,880px)] md:w-[min(calc(100vw-4rem),1120px)] md:-translate-x-1/2 md:-translate-y-1/2 md:flex-row md:rounded-2xl md:border md:border-black/[0.08] dark:md:border-border data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-[0.98]"
        >
          <aside className="flex max-h-56 shrink-0 flex-col border-b border-black/[0.06] bg-[#f7f7f8] dark:border-sidebar-border dark:bg-sidebar md:max-h-none md:w-[232px] md:border-b-0 md:border-r">
            <div className="flex h-14 shrink-0 items-center justify-between gap-2 px-4">
              <DialogPrimitive.Title className="text-[15px] font-semibold text-gray-950 dark:text-foreground">
                Settings
              </DialogPrimitive.Title>
              <ThemeToggle align="start" />
            </div>
            {section ? (
              <SettingsNav
                section={section}
                className="custom-sidebar-scrollbar min-h-0 flex-1 overflow-y-auto px-2 pb-4 pt-1"
              />
            ) : null}
          </aside>

          <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
            <DialogPrimitive.Close
              className="absolute right-3 top-3 z-10 inline-flex h-8 w-8 items-center justify-center rounded-lg text-gray-500 transition-colors hover:bg-black/[0.05] hover:text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:text-gray-400 dark:hover:bg-white/10 dark:hover:text-white"
              aria-label="Close settings"
            >
              <X className="h-4 w-4" />
            </DialogPrimitive.Close>
            <SettingsModalContext.Provider value={true}>
              <div className="min-h-0 flex-1">{Page ? <Page key={section} /> : null}</div>
            </SettingsModalContext.Provider>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
