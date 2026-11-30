import type { ReactElement } from "react";
import IcpProfilesPage from "@/components/settings/icp/icp-profiles-page";
import LegacyIcpSettingsPage from "@/components/settings/icp/legacy-icp-settings-page";
import { isIcpProfilesUiEnabled } from "@/lib/icpProfilesFeature";

export default function IcpSettingsPage() {
  return isIcpProfilesUiEnabled() ? <IcpProfilesPage /> : <LegacyIcpSettingsPage />;
}

IcpSettingsPage.getLayout = function getLayout(page: ReactElement) {
  return page;
};
