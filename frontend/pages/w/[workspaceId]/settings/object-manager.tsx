// @ts-nocheck
import SettingsLayout from "@/components/settings/settings-layout";
import { Card } from "@/components/ui/card";

export default function ObjectManagerPage() {
  return (
    <SettingsLayout activeSection="/settings/object-manager">
      <div className="flex flex-col gap-6 p-8">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Object Manager</h1>
          <p className="text-sm text-gray-600 mt-1">
            Manage objects and data structures
          </p>
        </div>
        <Card className="p-6">
          <p className="text-gray-600">Object manager coming soon...</p>
        </Card>
      </div>
    </SettingsLayout>
  );
}

ObjectManagerPage.getLayout = function getLayout(page) {
  return page;
};

