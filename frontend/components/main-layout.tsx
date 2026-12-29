
// @ts-nocheck
import { useState, useEffect, ReactNode } from "react";
import { useRouter } from "next/router";
import LayoutSidebar from "@/components/layout-sidebar";
import LayoutHeader from "@/components/layout-header";
import WorkspaceRouteGuard from "@/components/WorkspaceRouteGuard";
import InboxReplyNotifier from "@/components/email-campaigns/InboxReplyNotifier";
import { SidebarProvider, SidebarInset } from "@/components/ui/sidebar";
import { HeaderProvider, useHeader } from "@/lib/HeaderContext";
import { cn } from "@/lib/utils";
import { isRecordDetailPath } from "@/lib/record-detail-ui";
import { SettingsModal, useSettingsLinkInterceptor } from "@/components/settings/settings-modal";
import { rememberAppPath } from "@/lib/settingsModal";
import { AgentPanelProvider, AgentSidePanel } from "@/components/agent-panel";

interface MainLayoutProps {
  children: ReactNode;
}

export default function MainLayout({ children }: MainLayoutProps) {
  const router = useRouter();
  const [pageTitle, setPageTitle] = useState("Home");
  const [showHeader, setShowHeader] = useState(true);
  const interceptSettingsLinks = useSettingsLinkInterceptor();

  // Settings URLs reopen as a popup over the last page the user was on.
  useEffect(() => {
    if (router.isReady) rememberAppPath(router.asPath);
  }, [router.isReady, router.asPath]);
  const isLeadFormPage =
    router.pathname === "/w/[workspaceId]/leads/create" ||
    router.pathname === "/w/[workspaceId]/leads/edit/[id]";
  const isFullPageForm = isLeadFormPage;
  const isCampaignInboxPage =
    router.pathname === "/w/[workspaceId]/email-campaigns/inbox" ||
    router.pathname === "/w/[workspaceId]/email-campaigns/replies";
  // Redesigned detail pages scroll as a whole page; older record pages keep
  // their fixed-height layout with inner scroll areas.
  const PAGE_SCROLL_DETAILS = new Set([
    "/w/[workspaceId]/leads/[id]",
    "/w/[workspaceId]/demo-bookings/[id]",
    "/w/[workspaceId]/accounts/[id]",
  ]);
  // The segment page fits the screen: its chat and detail panels scroll inside.
  const isSplitPanelPage = router.pathname === "/w/[workspaceId]/autopilot/[id]";
  const isRecordDetailPage =
    isSplitPanelPage ||
    (isRecordDetailPath(router.pathname) && !PAGE_SCROLL_DETAILS.has(router.pathname));

  // Update page title based on current route
  useEffect(() => {
    const path = router.pathname;

    // Hide header on full-page forms and editors (settings pages have their own)
    const hideHeaderPaths = [
      "/w/[workspaceId]/leads/create",
      "/w/[workspaceId]/leads/edit/[id]",
      "/w/[workspaceId]/autopilot/setup",
    ];
    const isSettingsPage = path.startsWith("/w/[workspaceId]/settings");
    setShowHeader(!hideHeaderPaths.includes(path) && !isSettingsPage);

    // Map specific paths to readable names
    const routeNames = {
      "/w/[workspaceId]/home": "Your team",
      "/w/[workspaceId]/replies": "Replies",
      "/w/[workspaceId]/for-you": "For you",
      "/w/[workspaceId]/live": "Live",
      "/w/[workspaceId]/insights": "Insights",
      "/w/[workspaceId]/profile": "Profile",
      "/w/[workspaceId]/leads": "Prospects",
      "/w/[workspaceId]/leads/reports": "Prospects",
      "/w/[workspaceId]/leads/do-not-contact": "Prospects",
      "/w/[workspaceId]/accounts": "Accounts",
      "/w/[workspaceId]/accounts/[id]": "Accounts",
      "/w/[workspaceId]/autopilot": "Segments",
      "/w/[workspaceId]/autopilot/[id]": "Segments",
      "/w/[workspaceId]/demo-bookings": "Meetings",
      "/w/[workspaceId]/demo-bookings/reports": "Meetings",
      "/w/[workspaceId]/demo-bookings/overview": "Meetings",
      "/w/[workspaceId]/demo-bookings/[id]": "Meetings",
      "/w/[workspaceId]/sequences": "Sequences",
      "/w/[workspaceId]/sequences/[id]": "Sequences",
      "/w/[workspaceId]/autopilot/site/[host]": "Segments",
      "/w/[workspaceId]/email-campaigns": "Sequences",
      "/w/[workspaceId]/email-campaigns/logs": "Send logs",
      "/w/[workspaceId]/email-campaigns/sequences/[id]": "Sequences",
      "/w/[workspaceId]/email-campaigns/broadcasts/[id]": "Sequences",
      "/w/[workspaceId]/linkedin-campaigns": "LinkedIn",
      "/w/[workspaceId]/workspace/activity": "Activity Log",
      "/w/[workspaceId]/workspace/branding": "Branding",
      "/w/[workspaceId]/meetings": "Meetings",
      "/w/[workspaceId]/team": "Team Management",
      "/w/[workspaceId]/settings/team": "Team Management",
      "/w/[workspaceId]/settings": "Settings",
      "/w/[workspaceId]/settings/icp": "Ideal customer profiles",
      "/w/[workspaceId]/settings/company-profile": "Company profile",
      "/w/[workspaceId]/connect-calendar": "Connect Calendar",
      "/w/[workspaceId]/notifications": "Notifications",
    };

    if (routeNames[path]) {
      setPageTitle(routeNames[path]);
    } else {
      // Fallback: Capitalize the last meaningful segment
      const segments = path.split("/").filter(Boolean);
      if (segments.length > 0) {
        const lastSegment = segments[segments.length - 1];
        // Remove query params or dynamic bracket syntax if present
        const cleanName = lastSegment.replace(/\[|\]/g, "").replace(/-/g, " ");
        setPageTitle(cleanName.charAt(0).toUpperCase() + cleanName.slice(1));
      } else {
        setPageTitle("Home");
      }
    }
  }, [router.pathname, router.query.segment]);

  function DashboardRefreshLoader() {
    const { refreshing } = useHeader();
    if (!refreshing) return null;
    return (
      <div
        className="pointer-events-none fixed left-0 right-0 top-0 z-50 h-0.5 overflow-hidden rounded-full bg-gray-200/90"
        role="status"
        aria-label="Updating dashboard"
      >
        <div className="dashboard-refresh-indeterminate h-full w-1/3 rounded-full bg-primary" />
      </div>
    );
  }

  return (
    <HeaderProvider>
      <DashboardRefreshLoader />
      <InboxReplyNotifier />
      <WorkspaceRouteGuard>
        <SidebarProvider>
          <AgentPanelProvider>
          <div
            className="flex h-screen overflow-hidden bg-background text-foreground w-full"
            onClickCapture={interceptSettingsLinks}
          >
            <LayoutSidebar />

            <SidebarInset className="flex-1 flex flex-col min-w-0 bg-background text-foreground">
              {showHeader && (
                <LayoutHeader title={pageTitle} />
              )}

              <main
                className={cn(
                  "min-h-0 flex-1 bg-[#fbfbfc] text-foreground dark:bg-background",
                  isFullPageForm ||
                    isCampaignInboxPage ||
                    isRecordDetailPage
                    ? "flex flex-col overflow-hidden"
                    : "overflow-y-auto",
                )}
              >
                <div
                  key={router.pathname}
                  className={cn(
                    "min-h-full",
                    (isFullPageForm ||
                      isCampaignInboxPage ||
                      isRecordDetailPage) &&
                    "flex min-h-0 flex-1 flex-col",
                    isCampaignInboxPage && "h-full min-h-0",
                  )}
                >
                  {children}
                </div>
              </main>
            </SidebarInset>
            <AgentSidePanel />
            <SettingsModal />
          </div>
          </AgentPanelProvider>
        </SidebarProvider>
      </WorkspaceRouteGuard>
    </HeaderProvider>
  );
}
