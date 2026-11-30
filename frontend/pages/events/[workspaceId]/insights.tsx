// @ts-nocheck
import type { ReactElement } from "react";
import MainLayout from "@/components/main-layout";
import { InsightsFiltersProvider } from "@/contexts/InsightsFiltersContext";
import InsightsPage from "@/components/insights/InsightsPage";

export default function WorkspaceInsights() {
  return (
    <InsightsFiltersProvider>
      <InsightsPage />
    </InsightsFiltersProvider>
  );
}

WorkspaceInsights.getLayout = function getLayout(page: ReactElement) {
  return <MainLayout>{page}</MainLayout>;
};
