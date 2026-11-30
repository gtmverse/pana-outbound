import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/router";
import MainLayout from "@/components/main-layout";
import { SectionLoader } from "@/components/ui/loader";
import { workspacePath } from "@/lib/workspacePath";

/** Team cards now live in Brand Kit > Business cards; old links land there. */
export default function BusinessCardsListPage() {
  const router = useRouter();
  const workspaceId = Array.isArray(router.query.workspaceId)
    ? router.query.workspaceId[0]
    : router.query.workspaceId;

  useEffect(() => {
    if (!router.isReady || !workspaceId) return;
    void router.replace(workspacePath(workspaceId, "/business-card"));
  }, [router, workspaceId]);

  return (
    <div className="flex min-h-[40vh] items-center justify-center">
      <SectionLoader />
    </div>
  );
}

BusinessCardsListPage.getLayout = function getLayout(page: ReactNode) {
  return <MainLayout className="h-full">{page}</MainLayout>;
};
