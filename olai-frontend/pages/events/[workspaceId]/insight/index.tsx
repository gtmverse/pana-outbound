import { type ReactElement } from "react";
import { useRouter } from "next/router";
import useSWR from "swr";
import MainLayout from "@/components/main-layout";
import { IndividualDateFilter, useIndividualDateRange } from "@/components/individual/IndividualDateFilter";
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
import { workspacePath } from "@/lib/workspacePath";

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
  const dateRange = useIndividualDateRange();

  const { data, error, isLoading } = useSWR(
    workspaceId ? ["individual-insights", workspaceId, dateRange.start, dateRange.end] : null,
    () =>
      loadIndividualInsights(workspaceId as string, {
        start: dateRange.start,
        end: dateRange.end,
      }),
  );

  return (
    <IndividualWorkspacePage
      title="Insights"
      subtitle="How your card, meetings, follow-ups, and spend moved."
      action={
        <IndividualDateFilter
          preset={dateRange.preset}
          start={dateRange.start}
          end={dateRange.end}
          customStart={dateRange.customStart}
          customEnd={dateRange.customEnd}
          onPreset={dateRange.choosePreset}
          onCustomStart={dateRange.setCustomStart}
          onCustomEnd={dateRange.setCustomEnd}
        />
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

          <ChartCard title="Activity" subtitle={`Daily totals for ${dateRange.label.toLowerCase()}.`}>
            <ActivityAreaChart
              data={data.activity}
              shareHref={
                workspaceId
                  ? workspacePath(workspaceId, "/business-card")
                  : undefined
              }
            />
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
