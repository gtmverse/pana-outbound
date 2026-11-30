import { useState } from "react";
import { mutate } from "swr";
import toast from "react-hot-toast";

import { Checkbox } from "@/components/ui/checkbox";
import { integrationsClient } from "@/lib/integrations/client";
import type { IntegrationConnection } from "@/lib/integrations/types";

/** CRMs a captured lead can be pushed to (mirrors backend crm_auto_push). */
export const AUTO_PUSH_CRM_PROVIDERS = new Set([
  "hubspot",
  "pipedrive",
  "salesforce",
  "zoho-crm",
  "attio",
  "microsoft-dynamics-365",
]);

type Props = {
  workspaceId: string;
  connection: IntegrationConnection;
  crmName: string;
  canManage: boolean;
};

/**
 * Per-CRM "push captured leads" checkbox. Every connected CRM has its own;
 * a new lead goes only to the CRMs that are ticked.
 */
export function CrmAutoPushCheckbox({ workspaceId, connection, crmName, canManage }: Props) {
  const [saving, setSaving] = useState(false);
  const [optimistic, setOptimistic] = useState<boolean | null>(null);
  const checked = optimistic ?? Boolean(connection.auto_push_leads);
  const inputId = `crm-auto-push-${connection.id}`;

  const handleChange = async (value: boolean) => {
    setOptimistic(value);
    setSaving(true);
    try {
      await integrationsClient.setConnectionAutoPush(connection.id, value);
      // Same key useIntegrations reads the connection list from.
      await mutate(["integration-connections", workspaceId]);
      toast.success(
        value
          ? `New leads will be pushed to ${crmName} as soon as they are captured`
          : `New leads will no longer be pushed to ${crmName}`,
      );
    } catch (err: any) {
      toast.error(err?.message || `Could not update ${crmName}`);
    } finally {
      setOptimistic(null);
      setSaving(false);
    }
  };

  return (
    <div className="mt-3 flex items-start gap-2">
      <Checkbox
        id={inputId}
        checked={checked}
        disabled={!canManage || saving}
        onCheckedChange={(value) => handleChange(value === true)}
        className="mt-0.5"
      />
      <label htmlFor={inputId} className="cursor-pointer select-none">
        <span className="block text-xs font-medium text-gray-700">
          Push captured leads to {crmName}
        </span>
        <span className="block text-xs text-gray-500">
          {canManage
            ? "Every new lead is sent here right away."
            : "Only workspace admins can change this."}
        </span>
      </label>
    </div>
  );
}
