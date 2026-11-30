// @ts-nocheck
"use client";

import { useHeader } from "@/lib/HeaderContext";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { Separator } from "@/components/ui/separator";
import { Button } from "@/components/ui/button";
import { ArrowLeft } from "lucide-react";
import { useRouter } from "next/router";
import { cn } from "@/lib/utils";
import {
  isRecordDetailPath,
  navigateToRecordList,
  recordDetailBorderClass,
} from "@/lib/record-detail-ui";
import {
  ModuleReportHeaderNav,
  getModuleReportTabConfig,
} from "@/components/reports/module-report-sub-nav";
import { EventsListHeaderNav } from "@/components/events/events-list-segment-tabs";
import LayoutHeaderTitle from "@/components/layout-header-title";

export default function LayoutHeader({ title: defaultTitle = "All events" }) {
  const { title, subtitle, actions, suppressTitle, hideBorder } = useHeader();
  const router = useRouter();
  const pageTitle = title || defaultTitle;
  const moduleTabConfig = getModuleReportTabConfig(router.pathname);
  const isEventsListPage = router.pathname === "/events/[workspaceId]/events";
  const moduleHeaderTabs = moduleTabConfig ? (
    <ModuleReportHeaderNav />
  ) : isEventsListPage ? (
    <EventsListHeaderNav />
  ) : null;
  const hidePageTitle =
    suppressTitle ||
    Boolean(moduleTabConfig?.suppressTitle) ||
    isEventsListPage;
  const isRecordDetailPage = isRecordDetailPath(router.pathname);
  const isEmailSignaturePage =
    router.pathname === "/events/[workspaceId]/email-signature";

  const handleBack = () => {
    navigateToRecordList(router);
  };

  return (
    <div
      className={cn(
        "flex h-14 shrink-0 items-center justify-between bg-white px-6 sticky top-0 z-40",
        !hideBorder &&
          !isEmailSignaturePage &&
          (isRecordDetailPage
            ? cn("border-b", recordDetailBorderClass)
            : "border-b border-[#e5e7eb]"),
      )}
    >
      {/* Left Section */}
      <div className="flex min-w-0 flex-1 items-center gap-4">
        <SidebarTrigger className="-ml-1" />
        {hidePageTitle ? (
          moduleHeaderTabs || subtitle ? (
            <>
              <Separator orientation="vertical" className="h-4" />
              <div className="flex min-w-0 items-center">
                {moduleHeaderTabs || subtitle}
              </div>
            </>
          ) : null
        ) : (
          <>
            <Separator orientation="vertical" className="h-4" />

            {title && router.pathname !== "/events/[workspaceId]/home" && (
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-gray-500 hover:text-gray-900"
                onClick={handleBack}
              >
                <ArrowLeft className="w-5 h-5" />
              </Button>
            )}

            <div className="flex min-w-0 flex-1 items-center gap-3 overflow-hidden">
              <LayoutHeaderTitle title={String(pageTitle)} />
              {subtitle ? (
                <>
                  <Separator
                    orientation="vertical"
                    className="hidden h-5 shrink-0 sm:block"
                  />
                  <div className="hidden shrink-0 items-center sm:flex">
                    {subtitle}
                  </div>
                </>
              ) : null}
            </div>
          </>
        )}
      </div>

      {/* Right Section */}
      <div className="flex flex-shrink-0 items-center gap-3">
        {!hidePageTitle && subtitle ? (
          <div className="flex items-center sm:hidden">{subtitle}</div>
        ) : null}
        {actions}
      </div>
    </div>
  );
}
