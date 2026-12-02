// @ts-nocheck
import SettingsLayout from "@/components/settings/settings-layout";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

export default function ImportExportPage() {
  return (
    <SettingsLayout activeSection="/settings/import-export">
      <div className="flex flex-col gap-6 p-8">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Import / Export</h1>
          <p className="text-sm text-gray-600 mt-1">
            Import or export your workspace data
          </p>
        </div>
        <Card className="p-6">
          <div className="space-y-4">
            <Button>Export Data</Button>
            <Button variant="outline">Import Data</Button>
          </div>
        </Card>
      </div>
    </SettingsLayout>
  );
}

ImportExportPage.getLayout = function getLayout(page) {
  return page;
};

