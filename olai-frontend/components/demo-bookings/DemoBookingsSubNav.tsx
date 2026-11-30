import {
  ModuleReportSubNav,
  DEMO_BOOKINGS_REPORT_TABS,
  MODULE_REPORT_TAB_CONFIGS,
} from "@/components/reports/module-report-sub-nav";

const DEMO_BOOKINGS_TAB_CONFIG = MODULE_REPORT_TAB_CONFIGS[0];

/** @deprecated Use ModuleReportSubNav with DEMO_BOOKINGS_REPORT_TABS */
export function DemoBookingsSubNav({ workspaceId }: { workspaceId: string }) {
  return (
    <ModuleReportSubNav
      workspaceId={workspaceId}
      tabs={DEMO_BOOKINGS_REPORT_TABS}
      baseHref="/demo-bookings"
      config={DEMO_BOOKINGS_TAB_CONFIG}
    />
  );
}
