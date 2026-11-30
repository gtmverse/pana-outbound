// @ts-nocheck
import { useEffect } from "react";
import { useRouter } from "next/router";
import MainLayout from "@/components/main-layout";
import { SectionLoader } from "@/components/ui/loader";
import { mergeShallowQuery } from "@/lib/workspacePath";

/** Legacy route — redirect to events list with Reports tab selected. */
export default function EventsReportsRedirectPage() {
  const router = useRouter();

  useEffect(() => {
    if (!router.isReady) return;
    router.replace(
      {
        pathname: "/events/[workspaceId]/events",
        query: mergeShallowQuery(
          "/events/[workspaceId]/events",
          router.query,
          { segment: "reports" },
        ),
      },
      undefined,
      { shallow: false },
    );
  }, [router.isReady, router.query]);

  return (
    <div className="flex min-h-[min(320px,50vh)] items-center justify-center">
      <SectionLoader />
    </div>
  );
}

EventsReportsRedirectPage.getLayout = function getLayout(page) {
  return <MainLayout>{page}</MainLayout>;
};
