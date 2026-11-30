
// @ts-nocheck
import { useState, useEffect, ReactNode } from "react";
import { isIcpProfilesUiEnabled } from "@/lib/icpProfilesFeature";
import { useRouter } from "next/router";
import LayoutSidebar from "@/components/layout-sidebar";
import LayoutHeader from "@/components/layout-header";
import WorkspaceRouteGuard from "@/components/WorkspaceRouteGuard";
import InboxReplyNotifier from "@/components/email-campaigns/InboxReplyNotifier";
import { SidebarProvider, SidebarInset } from "@/components/ui/sidebar";
import { HeaderProvider, useHeader } from "@/lib/HeaderContext";
import { cn } from "@/lib/utils";
import { isRecordDetailPath } from "@/lib/record-detail-ui";

interface MainLayoutProps {
  children: ReactNode;
}

export default function MainLayout({ children }: MainLayoutProps) {
  const router = useRouter();
  const [pageTitle, setPageTitle] = useState("Dashboard");
  const [showHeader, setShowHeader] = useState(true);
  const isLeadFormPage =
    router.pathname === "/events/[workspaceId]/leads/create" ||
    router.pathname === "/events/[workspaceId]/leads/edit/[id]";
  const isEventFormPage =
    router.pathname === "/events/[workspaceId]/create" ||
    router.pathname === "/events/[workspaceId]/[id]/edit";
  const isExpenseFormPage =
    router.pathname === "/events/[workspaceId]/expenses/new";
  const isFullPageForm =
    isLeadFormPage || isEventFormPage || isExpenseFormPage;
  const isCalendarPage = router.pathname === "/events/[workspaceId]/calendar";
  const isCampaignInboxPage =
    router.pathname === "/events/[workspaceId]/email-campaigns/inbox" ||
    router.pathname === "/events/[workspaceId]/email-campaigns/replies";
  const isBusinessCardsPage = router.pathname === "/events/[workspaceId]/business-cards";
  const asPath = String(router.asPath || "").split("?")[0];
  const isEditorPath = (suffix) =>
    router.pathname === `/events/[workspaceId]${suffix}` ||
    asPath.endsWith(suffix);
  const isIndividualCardEditor =
    isEditorPath("/business-card/editor") ||
    isEditorPath("/email-signature/editor") ||
    isEditorPath("/virtual-backgrounds/editor") ||
    isEditorPath("/qr-code/editor");
  const isRecordDetailPage = isRecordDetailPath(router.pathname);

  // Update page title based on current route
  useEffect(() => {
    const path = router.pathname;

    // Hide header for event creation and edit pages, and settings pages
    const hideHeaderPaths = [
      "/events/discover",
      "/events/[workspaceId]/discover",
      "/events/[workspaceId]/create",
      "/events/[workspaceId]/[id]/edit",
      "/events/[workspaceId]/leads/create",
      "/events/[workspaceId]/leads/edit/[id]",
      "/events/[workspaceId]/expenses/new",
      "/events/[workspaceId]/business-card/editor",
      "/events/[workspaceId]/email-signature/editor",
      "/events/[workspaceId]/virtual-backgrounds/editor",
      "/events/[workspaceId]/qr-code/editor",
    ];
    const isSettingsPage = path.startsWith("/events/[workspaceId]/settings");
    setShowHeader(!hideHeaderPaths.includes(path) && !isSettingsPage);

    // Map specific paths to readable names
    const routeNames = {
      "/events/[workspaceId]/dashboard": "Dashboard",
      "/events/[workspaceId]/insights": "Insights",
      "/events/[workspaceId]/profile": "Profile",
      "/events/[workspaceId]/events": "All events",
      "/events/[workspaceId]/events/reports": "All events",
      "/events/[workspaceId]/create": "Create Event",
      "/events/[workspaceId]/discover": "Discover events",
      "/events/[workspaceId]/calendar": "Event Calendar",
      "/events/[workspaceId]/tasks": "Event Tasks",
      "/events/[workspaceId]/assets": "Event Assets",
      "/events/[workspaceId]/meetups": "Meetups",
      "/events/[workspaceId]/leads": "Contacts",
      "/events/[workspaceId]/leads/reports": "Contacts",
      "/events/[workspaceId]/expenses": "Expenses",
      "/events/[workspaceId]/expenses/reports": "Expenses",
      "/events/[workspaceId]/expenses/budgets": "Budgets",
      "/events/[workspaceId]/expenses/budgets/reports": "Budgets",
      "/events/[workspaceId]/roi": "ROI Calculator",
      "/events/[workspaceId]/demo-bookings": "Demo Bookings",
      "/events/[workspaceId]/demo-bookings/reports": "Demo Bookings",
      "/events/[workspaceId]/demo-bookings/overview": "Demo Bookings",
      "/events/[workspaceId]/demo-bookings/[id]": "Demo Bookings",
      "/events/[workspaceId]/ai-notetaker": "AI notetaker",
      "/events/[workspaceId]/email-campaigns": "Email campaigns",
      "/events/[workspaceId]/email-campaigns/logs": "Send logs",
      "/events/[workspaceId]/email-campaigns/sequences/[id]": "Campaigns",
      "/events/[workspaceId]/email-campaigns/broadcasts/[id]": "Campaigns",
      "/events/[workspaceId]/workspace/activity": "Activity Log",
      "/events/[workspaceId]/workspace/branding": "Branding",
      "/events/[workspaceId]/business-cards": "Business Cards",
      "/events/[workspaceId]/business-cards/editor": "Template Configuration",
      "/events/[workspaceId]/meetings": "Meetings",
      "/events/[workspaceId]/inbox": "Inbox",
      "/events/[workspaceId]/follow-ups": "Follow-ups",
      "/events/[workspaceId]/home": "Dashboard",
      "/events/[workspaceId]/business-card": "Business card",
      "/events/[workspaceId]/business-card/editor": "Business card editor",
      "/events/[workspaceId]/email-signature": "Email signature",
      "/events/[workspaceId]/email-signature/editor": "Email signature",
      "/events/[workspaceId]/qr-code": "QR code",
      "/events/[workspaceId]/qr-code/editor": "QR code",
      "/events/[workspaceId]/virtual-backgrounds": "Virtual backgrounds",
      "/events/[workspaceId]/virtual-backgrounds/editor": "Virtual background",
      "/events/[workspaceId]/expense": "Expenses",
      "/events/[workspaceId]/insight": "Insights",
      "/events/[workspaceId]/team": "Team Management",
      "/events/[workspaceId]/settings/team": "Team Management",
      "/events/[workspaceId]/settings": "Settings",
      "/events/[workspaceId]/settings/icp": isIcpProfilesUiEnabled()
        ? "Ideal customer profiles"
        : "Event discovery (ICP)",
      "/events/[workspaceId]/settings/company-profile": "Company profile",
      "/events/[workspaceId]/settings/event-preferences": "Event preferences",
      "/events/[workspaceId]/connect-calendar": "Connect Calendar",
      "/events/[workspaceId]/notifications": "Notifications",
    };

    if (path === "/events/[workspaceId]/dashboard") {
      setPageTitle("Dashboard");
    } else if (
      path === "/events/[workspaceId]/events" &&
      router.query.segment === "reports"
    ) {
      setPageTitle("Events Report");
    } else if (routeNames[path]) {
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
        setPageTitle("Dashboard");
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
          <div className="flex h-screen overflow-hidden bg-background text-foreground w-full">
            {!isIndividualCardEditor && <LayoutSidebar />}

            <SidebarInset className="flex-1 flex flex-col min-w-0 bg-background text-foreground">
              {showHeader && !isIndividualCardEditor && (
                <LayoutHeader title={pageTitle} />
              )}

              <main
                className={cn(
                  "min-h-0 flex-1 bg-background text-foreground",
                  isFullPageForm ||
                    isCalendarPage ||
                    isCampaignInboxPage ||
                    isRecordDetailPage ||
                    isIndividualCardEditor
                    ? "flex flex-col overflow-hidden"
                    : "overflow-y-auto",
                )}
              >
                <div
                  key={router.pathname}
                  className={cn(
                    "min-h-full",
                    (isFullPageForm ||
                      isCalendarPage ||
                      isCampaignInboxPage ||
                      isRecordDetailPage ||
                      isIndividualCardEditor) &&
                    "flex min-h-0 flex-1 flex-col",
                    (isCalendarPage || isCampaignInboxPage) && "h-full min-h-0",
                    (isBusinessCardsPage || isIndividualCardEditor) &&
                    "h-full min-h-0",
                  )}
                >
                  {children}
                </div>
              </main>
            </SidebarInset>
          </div>
        </SidebarProvider>
      </WorkspaceRouteGuard>
    </HeaderProvider>
  );
}
