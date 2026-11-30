// @ts-nocheck
import { useEffect } from "react";
import { useRouter } from "next/router";

export default function PlatformCreditsRedirect() {
  const router = useRouter();

  useEffect(() => {
    const query = { tab: "credits" };
    if (typeof router.query.workspace === "string" && router.query.workspace) {
      query.workspace = router.query.workspace;
      query.tab = "workspaces";
    }
    router.replace({ pathname: "/platform/workspaces", query });
  }, [router]);

  return null;
}

PlatformCreditsRedirect.getLayout = function getLayout(page) {
  return page;
};
