// @ts-nocheck
import SettingsLayout from "@/components/settings/settings-layout";
import { Card } from "@/components/ui/card";

export default function AuditLogsPage() {
  return (
    <SettingsLayout activeSection="/settings/audit-logs">
      <div className="flex flex-col gap-6 p-8">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Audit Logs</h1>
          <p className="text-sm text-gray-600 mt-1">
            View activity logs for your workspace
          </p>
        </div>
        <Card className="p-6">
          <p className="text-gray-600">Audit logs coming soon...</p>
        </Card>
      </div>
    </SettingsLayout>
  );
}

AuditLogsPage.getLayout = function getLayout(page) {
  return page;
};

