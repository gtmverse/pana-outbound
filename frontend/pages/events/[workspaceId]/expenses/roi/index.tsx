// @ts-nocheck
import dynamic from "next/dynamic";
import { useRouter } from "next/router";
import MainLayout from "@/components/main-layout";
import useSWR from "swr";
import apiClient from "@/lib/apiClient";
import DashboardChartSkeleton from "@/components/dashboard/DashboardChartSkeleton";

const ROIDashboard = dynamic(
  () =>
    import("@/components/expenses/ROIDashboard").then((mod) => mod.ROIDashboard),
  {
    loading: () => <DashboardChartSkeleton minHeight={480} />,
  },
);

export default function ExpenseROIPage() {
  const router = useRouter();
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = userData?.active_workspace?.id;

  if (!workspaceId) return null;

  return (
    <div className="bg-white flex flex-col w-full h-full min-h-0 overflow-hidden">
      <div className="flex-1 min-h-0 overflow-y-auto p-8 space-y-8 max-w-[1600px] mx-auto w-full">
        <div>
          <h1 className="text-3xl font-bold text-gray-900 tracking-tight">
            Expense ROI
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            Track spend by event and category. Compare budget vs actual.
          </p>
        </div>

        <ROIDashboard workspaceId={workspaceId} />
      </div>
    </div>
  );
}

ExpenseROIPage.getLayout = function getLayout(page: React.ReactNode) {
  return <MainLayout>{page}</MainLayout>;
};
