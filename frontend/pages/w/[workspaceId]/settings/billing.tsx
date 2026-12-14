import { useEffect, type ReactElement } from "react";
import { useRouter } from "next/router";
import SettingsLayout from "@/components/settings/settings-layout";
import { SectionLoader } from "@/components/ui/loader";

/** Billing lives on Plan & credits now (pay as you go, no subscriptions). */
export default function BillingRedirect() {
  const router = useRouter();
  useEffect(() => {
    if (!router.isReady) return;
    const ws = router.query.workspaceId;
    const id = Array.isArray(ws) ? ws[0] : ws;
    if (id) void router.replace({ pathname: `/w/${id}/settings/plans`, query: {} });
  }, [router]);
  return (
    <SettingsLayout activeSection="/settings/plans">
      <SectionLoader className="py-16" />
    </SettingsLayout>
  );
}

BillingRedirect.getLayout = function getLayout(page: ReactElement) {
  return page;
};
