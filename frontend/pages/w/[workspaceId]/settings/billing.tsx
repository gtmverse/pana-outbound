import type { ReactElement } from "react";
import SettingsLayout from "@/components/settings/settings-layout";

/** Billing lives on Plan & credits now; /settings/billing opens that section of the popup. */
export default function BillingRedirect() {
  return <SettingsLayout />;
}

BillingRedirect.getLayout = function getLayout(page: ReactElement) {
  return page;
};
