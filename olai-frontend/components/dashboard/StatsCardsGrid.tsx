// @ts-nocheck
import { memo, useMemo } from "react";
import StatsCard from "./StatsCard";
import { UserCheck, Calendar, TrendingUp, CalendarDays } from "lucide-react";
import { formatWorkspaceCurrency } from "@/lib/formatWorkspaceCurrency";
import { useRouter } from "next/router";

function StatsCardsGrid({ data, loading, currency = "USD" }) {

  const router = useRouter();
  const { workspaceId } = router.query;

  const handleNavigation = (path: string) => {
    if (!workspaceId) return;

    router.push(`/events/${workspaceId}${path}`);
  };

  const statsData = useMemo(() => {
    if (!data) return null;
    return [
      {
        title: "Leads captured",
        value: data.leadsCaptured.toLocaleString(),
        subtitle: "In selected period · excludes CRM",
        growthPercentage: data.leadsGrowth,
        icon: UserCheck,
        iconBgColor: "rgba(63, 150, 255, 0.1)",
        href: "/leads",
      },
      {
        title: "Demo bookings",
        value: String(data.demoBookings),
        subtitle: "Scheduled demos · vs prior period",
        growthPercentage: data.demoGrowth,
        icon: Calendar,
        iconBgColor: "rgba(158, 19, 230, 0.1)",
        href: "/demo-bookings",
      },
      {
        title: "Events in period",
        value: String(data.eventsCount ?? 0),
        subtitle: "Events in range · vs prior period",
        growthPercentage: data.eventsGrowth ?? "—",
        icon: CalendarDays,
        iconBgColor: "rgba(246, 119, 59, 0.12)",
        href: "/events",
      },
      {
        title: "Revenue influenced",
        value: formatWorkspaceCurrency(data.revenueInfluenced, currency),
        subtitle: "Expected revenue · vs prior period",
        growthPercentage: data.revenueGrowth,
        icon: TrendingUp,
        iconBgColor: "rgba(0, 195, 80, 0.1)",
        href: "/expenses",
      },
    ];
  }, [data, currency]);

  if (loading || !data || !statsData) {
    return (
      <div className="grid w-full grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5 xl:grid-cols-4">
        {[1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="h-[152px] animate-pulse rounded-2xl border border-gray-200/80 bg-gray-100/80"
          />
        ))}
      </div>
    );
  }

  return (
    <div className="grid w-full grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5 xl:grid-cols-4">
      {statsData.map((stat) => (
        <div
          key={stat.title}
          onClick={() => handleNavigation(stat.href)}
          className="cursor-pointer transition-transform hover:scale-[1.02]"
        >
          <StatsCard key={stat.title} {...stat} />
        </div>
      ))}
    </div>
  );
}

export default memo(StatsCardsGrid);
