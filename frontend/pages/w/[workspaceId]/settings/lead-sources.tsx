// @ts-nocheck
import SettingsLayout from "@/components/settings/settings-layout";
import { Card } from "@/components/ui/card";

export default function LeadSourcesPage() {
  return (
    <SettingsLayout activeSection="/settings/lead-sources">
      <div className="flex flex-col gap-6 p-8">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Lead Sources</h1>
          <p className="text-sm text-gray-600 mt-1">
            Manage where your prospects come from
          </p>
        </div>
        <Card className="p-6">
          <p className="text-gray-600">Lead sources management coming soon...</p>
        </Card>
      </div>
    </SettingsLayout>
  );
}

LeadSourcesPage.getLayout = function getLayout(page) {
  return page;
};

