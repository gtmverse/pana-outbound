import type { ReactElement } from "react";
import SettingsLayout from "@/components/settings/settings-layout";

/** /settings opens the settings popup at Agent behaviour (see SettingsLayout). */
export default function SettingsPage() {
  return <SettingsLayout />;
}

SettingsPage.getLayout = function getLayout(page: ReactElement) {
  return page;
};
