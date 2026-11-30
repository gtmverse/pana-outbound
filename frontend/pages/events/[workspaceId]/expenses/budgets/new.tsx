// @ts-nocheck
import { useEffect } from "react";
import { useRouter } from "next/router";
import MainLayout from "@/components/main-layout";
import useSWR from "swr";
import apiClient from "@/lib/apiClient";
import { workspacePath } from "@/lib/workspacePath";
import { SectionLoader } from "@/components/ui/loader";

/** Legacy route — opens create dialog on the budgets list. */
export default function NewBudgetPage() {
  const router = useRouter();
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = userData?.active_workspace?.id;

  useEffect(() => {
    if (!workspaceId || !router.isReady) return;
    router.replace(
      {
        pathname: "/events/[workspaceId]/expenses/budgets",
        query: { workspaceId, create: "1" },
      },
      workspacePath(workspaceId, "/expenses/budgets?create=1"),
    );
  }, [workspaceId, router.isReady, router]);

  return (
    <div className="flex h-full items-center justify-center">
      <SectionLoader />
    </div>
  );
}

NewBudgetPage.getLayout = function getLayout(page) {
  return <MainLayout>{page}</MainLayout>;
};
