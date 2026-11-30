import { useEffect, useState, type ReactElement } from "react";
import { useHeader } from "@/lib/HeaderContext";
import { useRouter } from "next/router";
import useSWR from "swr";
import MainLayout from "@/components/main-layout";
import IndividualHomeDashboard from "@/components/individual/IndividualHomeDashboard";
import {
  IndividualPageLoading,
  IndividualWorkspacePage,
} from "@/components/individual/IndividualWorkspacePage";
import OlaiHomeGettingStarted from "@/components/individual/OlaiHomeGettingStarted";
import { useOwnBusinessCard } from "@/components/individual/useOwnBusinessCard";
import apiClient from "@/lib/apiClient";
import { IndividualDateFilter, useIndividualDateRange } from "@/components/individual/IndividualDateFilter";
import {
  hasIndividualDashboardUsage,
  loadIndividualDashboard,
} from "@/lib/individualAnalytics";

function forceKpiStorageKey(workspaceId: string) {
  return `olai_home_show_kpi_${workspaceId}`;
}

function firstNameFromProfile(me: {
  user?: {
    first_name?: string;
    name?: string;
    full_name?: string;
    email?: string;
  } | null;
} | null | undefined) {
  const user = me?.user;
  const explicit = (user?.first_name || "").trim();
  if (explicit) return explicit;
  const full = (user?.name || user?.full_name || "").trim();
  if (full) return full.split(/\s+/)[0] || "";
  const email = (user?.email || "").trim();
  if (email.includes("@")) return email.split("@")[0] || "";
  return "";
}

function IndividualDashboardPage() {
  const router = useRouter();
  const { setTitle } = useHeader();
  const workspaceId = Array.isArray(router.query.workspaceId)
    ? router.query.workspaceId[0]
    : router.query.workspaceId;

  const dateRange = useIndividualDateRange();
  const { data, error, isLoading, mutate } = useSWR(
    workspaceId ? ["individual-home", workspaceId, dateRange.start, dateRange.end] : null,
    () =>
      loadIndividualDashboard(workspaceId as string, {
        start: dateRange.start,
        end: dateRange.end,
      }),
  );
  const { data: me } = useSWR("user-profile", () => apiClient.getMe());
  const { card, cards, currentUserId, isLoading: cardLoading } = useOwnBusinessCard(workspaceId);
  const myCards = currentUserId
    ? cards.filter((row) => String(row.user) === String(currentUserId))
    : cards;

  const [forceKpi, setForceKpi] = useState(false);

  useEffect(() => {
    if (!workspaceId || typeof window === "undefined") return;
    try {
      setForceKpi(
        window.sessionStorage.getItem(forceKpiStorageKey(workspaceId)) === "1",
      );
    } catch {
      setForceKpi(false);
    }
  }, [workspaceId]);

  // Clean ?welcome=1 from the URL after landing from onboarding.
  useEffect(() => {
    if (!router.isReady) return;
    const raw = router.query.welcome;
    const welcome = Array.isArray(raw) ? raw[0] : raw;
    if (welcome !== "1") return;
    const nextQuery = { ...router.query };
    delete nextQuery.welcome;
    void router.replace(
      { pathname: router.pathname, query: nextQuery },
      undefined,
      { shallow: true },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router.isReady, router.query.welcome]);

  const hasUsage = hasIndividualDashboardUsage(data);
  const showGettingStarted =
    Boolean(workspaceId) &&
    !forceKpi &&
    !hasUsage &&
    !isLoading &&
    !cardLoading &&
    Boolean(data) &&
    !error;

  const showKpiDashboard = Boolean(data) && !error && (hasUsage || forceKpi);

  useEffect(() => {
    setTitle(showGettingStarted ? "Welcome" : "");
    return () => setTitle("");
  }, [setTitle, showGettingStarted]);

  const onShowDashboard = () => {
    if (!workspaceId) return;
    try {
      window.sessionStorage.setItem(forceKpiStorageKey(workspaceId), "1");
    } catch {
      // ignore
    }
    setForceKpi(true);
  };

  return (
    <div className="min-h-full w-full bg-[#FFF9F6]">
    <IndividualWorkspacePage
      wide
      className={
        showGettingStarted
          ? "gap-3.5 bg-transparent sm:gap-4"
          : "gap-6 bg-transparent sm:gap-8"
      }
    >
      {!workspaceId || (isLoading && !data) || (cardLoading && !data) ? (
        <IndividualPageLoading />
      ) : error || !data ? (
        <p className="text-sm text-gray-500">Couldn’t load the dashboard. Refresh and try again.</p>
      ) : showGettingStarted ? (
        <OlaiHomeGettingStarted
          workspaceId={workspaceId as string}
          firstName={firstNameFromProfile(me)}
          card={card}
          onShowDashboard={onShowDashboard}
        />
      ) : showKpiDashboard ? (
        <IndividualHomeDashboard
          workspaceId={workspaceId as string}
          firstName={firstNameFromProfile(me)}
          data={data}
          card={card}
          cards={myCards}
          rangeLabel={dateRange.label}
          dateFilter={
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
          onRefresh={() => {
            void mutate();
          }}
        />
      ) : (
        <IndividualPageLoading />
      )}
    </IndividualWorkspacePage>
    </div>
  );
}

IndividualDashboardPage.getLayout = function getLayout(page: ReactElement) {
  return <MainLayout>{page}</MainLayout>;
};

export default IndividualDashboardPage;
