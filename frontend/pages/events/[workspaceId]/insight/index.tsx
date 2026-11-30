import { useState, type ReactElement } from "react";
import { useRouter } from "next/router";
import useSWR from "swr";
import MainLayout from "@/components/main-layout";
import {
  IndividualPageLoading,
  IndividualWorkspacePage,
} from "@/components/individual/IndividualWorkspacePage";
import {
  ActivityAreaChart,
  ChartCard,
  NamedBarChart,
  NamedDonut,
} from "@/components/individual/analytics/IndividualCharts";
import { formatMoney, loadIndividualInsights } from "@/lib/individualAnalytics";

const RANGES = [
  { days: 7, label: "7 days" },
  { days: 30, label: "30 days" },
] as const;

function Kpi({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white px-4 py-3 shadow-sm">
      <p className="text-xs font-medium text-gray-500">{label}</p>
      <p className="mt-1 text-xl font-semibold tracking-tight text-gray-900">{value}</p>
    </div>
  );
}

function IndividualInsightsPage() {
  const router = useRouter();
  const workspaceId = Array.isArray(router.query.workspaceId)
    ? router.query.workspaceId[0]
    : router.query.workspaceId;
  const [days, setDays] = useState<7 | 30>(30);

  const { data, error, isLoading } = useSWR(
    workspaceId ? ["individual-insights", workspaceId, days] : null,
    () => loadIndividualInsights(workspaceId as string, days),
  );

  return (
    <IndividualWorkspacePage
      title="Insights"
      subtitle="How your card, meetings, follow-ups, and spend moved."
      action={
        <div className="inline-flex rounded-lg border border-gray-200 bg-white p-0.5">
          {RANGES.map((range) => (
            <button
              key={range.days}
              type="button"
              onClick={() => setDays(range.days)}
              className={
                days === range.days
                  ? "rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground"
                  : "rounded-md px-3 py-1.5 text-sm font-medium text-gray-600 hover:bg-gray-50"
              }
            >
              {range.label}
            </button>
          ))}
        </div>
      }
    >
      {!workspaceId || (isLoading && !data) ? (
        <IndividualPageLoading />
      ) : error || !data ? (
        <p className="text-sm text-gray-500">Couldn’t load insights. Refresh and try again.</p>
      ) : (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            <Kpi label="Card views" value={data.views} />
            <Kpi label="QR scans" value={data.scans} />
            <Kpi label="New contacts" value={data.contacts} />
            <Kpi label="Meetings" value={data.meetings} />
            <Kpi label="Spend" value={formatMoney(data.spend, data.currency)} />
          </div>

          <ChartCard title="Activity" subtitle={`Daily totals for the last ${days} days.`}>
            <ActivityAreaChart data={data.activity} />
          </ChartCard>

          <div className="grid gap-4 lg:grid-cols-2">
            <ChartCard title="Meetings by type" subtitle="Google Meet, in person, and any other bookings.">
              <NamedDonut data={data.modes} empty="No meetings in this range." />
            </ChartCard>
            <ChartCard title="Spend by category" subtitle="Where the money went.">
              <NamedBarChart
                data={data.spendByCategory}
                empty="No expenses in this range."
                color="#0ea5e9"
                horizontal
                valueLabel="Spend"
              />
            </ChartCard>
            <ChartCard title="Follow-ups" subtitle="Completed and still open this month.">
              <NamedBarChart
                data={data.followUpSplit}
                empty="No follow-ups this month."
                color="#10b981"
              />
            </ChartCard>
            <ChartCard title="Contacts by event" subtitle="New contacts tied to each event.">
              <NamedBarChart
                data={data.eventsChart}
                empty="No event contacts in this range."
                color="#8b5cf6"
                horizontal
                valueLabel="Contacts"
              />
            </ChartCard>
          </div>
        </div>
      )}
    </IndividualWorkspacePage>
  );
}

IndividualInsightsPage.getLayout = function getLayout(page: ReactElement) {
  return <MainLayout>{page}</MainLayout>;
};

export default IndividualInsightsPage;
