import type { ReactElement } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import useSWR from "swr";
import { Calendar, ListTodo, TrendingUp, UserCheck } from "lucide-react";
import MainLayout from "@/components/main-layout";
import {
  IndividualPageLoading,
  IndividualWorkspacePage,
} from "@/components/individual/IndividualWorkspacePage";
import { DashboardActivityChart } from "@/components/individual/analytics/IndividualCharts";
import StatsCard from "@/components/dashboard/StatsCard";
import { UserAvatar } from "@/components/ui/user-avatar";
import { formatMoney, loadIndividualDashboard } from "@/lib/individualAnalytics";
import { workspacePath } from "@/lib/workspacePath";

function GlanceCell({
  label,
  value,
  href,
  hint,
}: {
  label: string;
  value: string;
  href: string;
  hint?: string;
}) {
  return (
    <Link href={href} className="block min-w-0 bg-white px-3 py-2 transition-colors hover:bg-gray-50/80 sm:px-4">
      <p className="truncate text-[11px] font-medium text-gray-500">{label}</p>
      <p className="mt-0.5 text-base font-semibold tabular-nums text-gray-900 sm:text-lg">{value}</p>
      {hint ? <p className="mt-0.5 truncate text-[10px] text-gray-400">{hint}</p> : null}
    </Link>
  );
}

function IndividualDashboardPage() {
  const router = useRouter();
  const workspaceId = Array.isArray(router.query.workspaceId)
    ? router.query.workspaceId[0]
    : router.query.workspaceId;

  const { data, error, isLoading } = useSWR(
    workspaceId ? ["individual-home", workspaceId] : null,
    () => loadIndividualDashboard(workspaceId as string),
  );

  const w = (suffix: string) => workspacePath(workspaceId, suffix);
  const followUps = data?.followUps;

  return (
    <div className="min-h-full w-full bg-slate-50">
    <IndividualWorkspacePage wide className="gap-6 bg-transparent sm:gap-8">
      <h1 className="text-[20px] font-semibold text-[rgb(17,24,39)]">
        👋 Welcome back! Here&apos;s your event performance overview.
      </h1>
      {!workspaceId || (isLoading && !data) ? (
        <IndividualPageLoading />
      ) : error || !data ? (
        <p className="text-sm text-gray-500">Couldn’t load the dashboard. Refresh and try again.</p>
      ) : (
        <div className="flex flex-col gap-6 sm:gap-8">
          <div className="grid w-full grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5 xl:grid-cols-4">
            <Link href={w("/leads")} className="transition-transform hover:scale-[1.02]">
              <StatsCard
                title="Contacts"
                value={data.contacts.toLocaleString()}
                subtitle="All time · people"
                growthPercentage="—"
                icon={UserCheck}
                iconBgColor="rgba(63, 150, 255, 0.1)"
              />
            </Link>
            <Link href={w("/demo-bookings")} className="transition-transform hover:scale-[1.02]">
              <StatsCard
                title="Meetings"
                value={String(data.meetings)}
                subtitle="Scheduled meetings"
                growthPercentage="—"
                icon={Calendar}
                iconBgColor="rgba(158, 19, 230, 0.1)"
              />
            </Link>
            <Link href={w("/follow-ups")} className="transition-transform hover:scale-[1.02]">
              <StatsCard
                title="Open follow-ups"
                value={String(data.openFollowUps)}
                subtitle="Still open"
                growthPercentage="—"
                icon={ListTodo}
                iconBgColor="rgba(246, 119, 59, 0.12)"
              />
            </Link>
            <Link href={w("/expenses")} className="transition-transform hover:scale-[1.02]">
              <StatsCard
                title="Spend"
                value={formatMoney(data.spend, data.currency)}
                subtitle="All"
                growthPercentage="—"
                icon={TrendingUp}
                iconBgColor="rgba(0, 195, 80, 0.1)"
              />
            </Link>
          </div>

          <div className="overflow-hidden rounded-2xl border border-gray-200/90 bg-white shadow-sm">
            <div className="flex items-center justify-between gap-2 border-b border-gray-100 px-4 py-2.5">
              <p className="text-xs font-medium text-gray-600">At a glance</p>
              <Link href={w("/insight")} className="text-xs font-medium text-[#8061FF] hover:underline">
                Full insights →
              </Link>
            </div>
            <div className="grid grid-cols-2 gap-px bg-gray-100 sm:grid-cols-3 lg:grid-cols-6">
              <GlanceCell label="Contacts" value={data.contacts.toLocaleString()} href={w("/leads")} hint="All" />
              <GlanceCell label="Meetings" value={String(data.meetings)} href={w("/demo-bookings")} />
              <GlanceCell label="Due now" value={String(followUps?.due_now ?? 0)} href={w("/follow-ups")} />
              <GlanceCell label="This week" value={String(followUps?.this_week ?? 0)} href={w("/follow-ups")} />
              <GlanceCell label="Completed" value={String(followUps?.completed ?? 0)} href={w("/follow-ups")} />
              <GlanceCell label="Spend" value={formatMoney(data.spend, data.currency)} href={w("/expenses")} hint="All" />
            </div>
          </div>

          <div className="grid items-start gap-6 xl:grid-cols-5">
            <section className="overflow-hidden rounded-2xl border border-gray-200/80 bg-white shadow-sm xl:col-span-3">
              <div className="flex flex-col gap-3 border-b border-gray-100 bg-gradient-to-r from-slate-50/90 to-white px-6 py-5 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h2 className="text-lg font-semibold tracking-tight text-gray-900">Activity</h2>
                  <p className="mt-0.5 text-sm text-gray-500">Card views and new contacts over the last 14 days</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-2 rounded-full border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-800 shadow-sm">
                    <span className="h-2 w-2 rounded-full bg-[#2563eb]" />
                    Card views
                  </span>
                  <span className="inline-flex items-center gap-2 rounded-full border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-800 shadow-sm">
                    <span className="h-2 w-2 rounded-full bg-[#9333ea]" />
                    Contacts
                  </span>
                </div>
              </div>
              <div className="px-2 pb-2 pt-4 sm:px-4">
                <DashboardActivityChart data={data.activity} />
              </div>
            </section>

            <section className="flex h-full flex-col gap-4 rounded-2xl border border-gray-200/80 bg-white p-5 shadow-sm xl:col-span-2">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-semibold tracking-tight text-gray-900">Recent contacts</h2>
                <Link href={w("/leads")} className="text-xs font-medium text-[#8061FF] hover:underline">
                  All contacts →
                </Link>
              </div>
              {data.recent.length ? (
                <div className="flex flex-col gap-3">
                  {data.recent.map((contact) => (
                    <Link
                      key={contact.id}
                      href={w(`/leads/${contact.id}`)}
                      className="flex items-center gap-3 rounded-xl px-1 py-1 hover:bg-gray-50"
                    >
                      <UserAvatar
                        name={contact.name}
                        email={contact.email}
                        toneSeed={`${contact.name}|${contact.email}`}
                        size="lg"
                        className="shrink-0"
                      />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold text-[#1a1a1a]">{contact.name}</span>
                        <span className="block truncate text-xs text-[#4a4a4a]">
                          {contact.company || contact.email || "—"}
                        </span>
                      </span>
                    </Link>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-[#6b7280]">No contacts yet.</p>
              )}
            </section>
          </div>
        </div>
      )}
    </IndividualWorkspacePage>
    </div>
  );
}

IndividualDashboardPage.getLayout = function getLayout(page: ReactElement) {
  return <MainLayout>{page}</MainLayout>;
};

export default IndividualDashboardPage;
