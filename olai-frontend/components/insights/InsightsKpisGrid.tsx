// @ts-nocheck
import { memo, useMemo } from "react";
import {
  TrendingUp,
  UserCheck,
  Eye,
  QrCode,
  Download,
  MousePointerClick,
  Users,
  CalendarDays,
} from "lucide-react";
import StatsCard from "@/components/dashboard/StatsCard";
import { formatWorkspaceCurrency } from "@/lib/formatWorkspaceCurrency";

function InsightsKpisGrid({ data, loading, error, currency = "USD" }) {
  const stats = useMemo(() => {
    if (!data) return null;
    return [
      {
        title: "Pipeline influenced",
        value: formatWorkspaceCurrency(data.pipeline_influenced || 0, currency),
        subtitle: "Expected revenue on events with activity",
        growthPercentage: data.pipeline_growth,
        icon: TrendingUp,
        iconBgColor: "rgba(0, 195, 80, 0.10)",
      },
      {
        title: "Leads captured",
        value: Number(data.leads_captured || 0).toLocaleString(),
        subtitle: "Event capture only (excludes CRM sync)",
        growthPercentage: data.leads_growth,
        icon: UserCheck,
        iconBgColor: "rgba(63, 150, 255, 0.10)",
      },
      {
        title: "CRM imported",
        value: Number(data.crm_leads_imported || 0).toLocaleString(),
        subtitle: "HubSpot, Pipedrive, and other syncs",
        growthPercentage: data.crm_leads_growth,
        icon: Users,
        iconBgColor: "rgba(13, 148, 136, 0.10)",
      },
      {
        title: "Card views",
        value: Number(data.card_views || 0).toLocaleString(),
        subtitle: "Public profile opens",
        growthPercentage: data.views_growth,
        icon: Eye,
        iconBgColor: "rgba(139, 92, 246, 0.10)",
      },
      {
        title: "Card scans",
        value: Number(data.card_scans || 0).toLocaleString(),
        subtitle: "QR scans across members",
        growthPercentage: data.scans_growth,
        icon: QrCode,
        iconBgColor: "rgba(14, 165, 233, 0.10)",
      },
      {
        title: "Contacts saved",
        value: Number(data.contact_downloads || 0).toLocaleString(),
        subtitle: "Visitors who kept your info",
        growthPercentage: data.downloads_growth,
        icon: Download,
        iconBgColor: "rgba(16, 185, 129, 0.10)",
      },
      {
        title: "Link taps",
        value: Number(data.link_taps || 0).toLocaleString(),
        subtitle: "Link clicks on public cards",
        growthPercentage: data.taps_growth,
        icon: MousePointerClick,
        iconBgColor: "rgba(236, 72, 153, 0.10)",
      },
      {
        title: "Active members",
        value: Number(data.active_members || 0).toLocaleString(),
        subtitle: "Captured or tracked activity",
        growthPercentage: data.active_members_growth,
        icon: Users,
        iconBgColor: "rgba(245, 158, 11, 0.10)",
      },
      {
        title: "Events run",
        value: Number(data.events_run || 0).toLocaleString(),
        subtitle: "Events active in the window",
        growthPercentage: data.events_growth,
        icon: CalendarDays,
        iconBgColor: "rgba(246, 119, 59, 0.12)",
      },
    ];
  }, [data, currency]);

  if (error) {
    const message =
      error instanceof Error
        ? error.message
        : typeof error === "string"
          ? error
          : "Something went wrong.";
    return (
      <div className="rounded-2xl border border-red-200/90 bg-red-50/90 px-5 py-4 text-sm text-red-900">
        <p className="font-semibold">Couldn&apos;t load metrics</p>
        <p className="mt-1 text-red-800/90">{message}</p>
      </div>
    );
  }

  if (loading || !data || !stats) {
    return (
      <div className="grid w-full grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5 lg:grid-cols-4">
        {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
          <div
            key={i}
            className="h-[152px] animate-pulse rounded-2xl border border-gray-200/80 bg-gray-100/80"
          />
        ))}
      </div>
    );
  }

  return (
    <div className="grid w-full grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5 lg:grid-cols-4">
      {stats.map((stat) => (
        <StatsCard key={stat.title} {...stat} />
      ))}
    </div>
  );
}

export default memo(InsightsKpisGrid);
