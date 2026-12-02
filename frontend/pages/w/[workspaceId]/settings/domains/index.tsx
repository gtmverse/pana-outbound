// @ts-nocheck
import { Fragment } from "react";
import { useState } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import { Check, Copy, Loader2, RefreshCw } from "lucide-react";
import SettingsLayout from "@/components/settings/settings-layout";
import { InlineLoader } from "@/components/ui/loader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { DeleteDialog } from "@/components/ui/delete-dialog";
import { SettingsTableRowActions } from "@/components/settings/settings-table-row-actions";
import {
  FieldLabel,
  settingsSheetContentClass,
  settingsSheetHeaderClass,
  settingsSheetBodyClass,
  settingsSheetFooterClass,
  SettingsEntityPageHeader,
  SettingsEntityTableShell,
  SettingsEntityTableHead,
  SettingsEntityTableCell,
  SettingsEntityEmptyRow,
  SettingsEntityLoadingRow,
  SettingsPrimaryButton,
} from "@/components/settings/settings-entity-ui";
import { useWorkspaceAdminSettingsAccess } from "@/lib/permissions";
import { TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { TooltipProvider } from "@/components/ui/tooltip";
import apiClient from "@/lib/apiClient";
import { cn } from "@/lib/utils";
import {
  PUBLIC_HOST_SERVICE_OPTIONS,
  statusBadgeClass,
} from "@/lib/publicHosts";
import { getPlatformShareRootUrl } from "@/lib/publicShareUrl";

function CopyField({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    await navigator.clipboard.writeText(value);
    setCopied(true);
    toast.success("Copied");
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="mt-2 flex max-w-xl gap-2">
      <Input
        readOnly
        value={value}
        className="h-9 rounded-lg border-gray-200 bg-white font-mono text-xs"
      />
      <Button
        type="button"
        variant="outline"
        size="icon"
        className="h-9 w-9 shrink-0 rounded-lg"
        onClick={copy}
      >
        {copied ? (
          <Check className="h-4 w-4 text-emerald-600" />
        ) : (
          <Copy className="h-4 w-4" />
        )}
      </Button>
    </div>
  );
}

export default function DomainsSettingsPage() {
  const [sheetOpen, setSheetOpen] = useState(false);
  const [newHostname, setNewHostname] = useState("");
  const [newServiceType, setNewServiceType] = useState("share");
  const [creating, setCreating] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [verifyId, setVerifyId] = useState(null);

  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = userData?.active_workspace?.id;
  const { canManage } = useWorkspaceAdminSettingsAccess(userData, workspaceId);

  const { data, isLoading, mutate } = useSWR(
    workspaceId ? `/workspace/${workspaceId}/public-hosts` : null,
    () => apiClient.getWorkspacePublicHosts(workspaceId),
  );

  const hosts = data?.hosts ?? [];
  const platformRoot = getPlatformShareRootUrl();
  const colSpan = canManage ? 5 : 4;

  const createHost = async () => {
    if (!workspaceId || !newHostname.trim()) return;
    setCreating(true);
    try {
      await apiClient.createWorkspacePublicHost(workspaceId, {
        hostname: newHostname.trim(),
        service_type: newServiceType,
        is_primary: true,
      });
      await mutate();
      setSheetOpen(false);
      setNewHostname("");
      setNewServiceType("share");
      toast.success("Domain added");
    } catch (e) {
      toast.error(e?.message || "Could not add domain");
    } finally {
      setCreating(false);
    }
  };

  const handleSheetOpenChange = (open: boolean) => {
    setSheetOpen(open);
    if (!open) {
      // Reset form fields when sheet closes
      setNewHostname("");
      setNewServiceType("share");
    }
  };

  const verifyHost = async (hostId: string) => {
    if (!workspaceId) return;
    setVerifyId(hostId);
    try {
      await apiClient.verifyWorkspacePublicHost(workspaceId, hostId);
      await mutate();
      toast.success("Verification checked");
    } catch (e) {
      toast.error(e?.message || "Verification failed");
    } finally {
      setVerifyId(null);
    }
  };

  const deleteHost = async () => {
    if (!workspaceId || !deleteTarget) return;
    try {
      await apiClient.deleteWorkspacePublicHost(workspaceId, deleteTarget.id);
      await mutate();
      toast.success("Domain removed");
    } catch (e) {
      toast.error(e?.message || "Could not remove domain");
    } finally {
      setDeleteTarget(null);
    }
  };

  return (
    <SettingsLayout activeSection="/settings/domains">
      <TooltipProvider delayDuration={200}>
        <div className="mx-auto max-w-5xl px-8 py-8">
          <SettingsEntityPageHeader
            title="Public domains"
            subtitle="Custom domains for public forms, events, and pages."
            canManage={canManage}
            action={
              <SettingsPrimaryButton onClick={() => setSheetOpen(true)}>
                Add domain
              </SettingsPrimaryButton>
            }
          />

          <div className="mb-6 rounded-lg border border-gray-200 bg-gray-50/50 px-5 py-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
              Platform URL
            </p>
            {platformRoot ? (
              <CopyField value={platformRoot} />
            ) : (
              <p className="mt-2 text-sm text-gray-600">
                Platform share URL is not configured. Set{" "}
                <code className="text-xs">NEXT_PUBLIC_SHARE_DOMAIN</code> in
                your deployment environment.
              </p>
            )}
          </div>

          <SettingsEntityTableShell>
            <TableHeader>
              <TableRow className="border-b border-gray-100 bg-gray-50/80 hover:bg-gray-50/80">
                <SettingsEntityTableHead>Hostname</SettingsEntityTableHead>
                <SettingsEntityTableHead>Service</SettingsEntityTableHead>
                <SettingsEntityTableHead>Status</SettingsEntityTableHead>
                <SettingsEntityTableHead>Primary</SettingsEntityTableHead>
                {canManage ? (
                  <SettingsEntityTableHead className="w-[7rem] text-right">
                    <span className="sr-only">Actions</span>
                  </SettingsEntityTableHead>
                ) : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <SettingsEntityLoadingRow
                  colSpan={colSpan}
                  label={
                    <div className="flex items-center justify-center gap-2">
                      <InlineLoader />
                      <span>Loading domains…</span>
                    </div>
                  }
                />
              ) : null}
              {!isLoading && hosts.length === 0 ? (
                <SettingsEntityEmptyRow colSpan={colSpan}>
                  No custom domains yet.
                  {canManage ? " Add a domain to get started." : null}
                </SettingsEntityEmptyRow>
              ) : null}
              {!isLoading &&
                hosts.map((host) => (
                  <Fragment key={host.id}>
                    <TableRow
                      className="group border-b border-gray-100 last:border-0 hover:bg-gray-50/60"
                    >
                      <SettingsEntityTableCell>
                        <span className="break-all font-medium font-mono text-sm text-gray-900">
                          {host.hostname}
                        </span>
                        {host.last_error ? (
                          <p className="mt-1 text-xs text-red-600">
                            {host.last_error}
                          </p>
                        ) : null}
                      </SettingsEntityTableCell>
                      <SettingsEntityTableCell>
                        {host.service_type_label || host.service_type}
                      </SettingsEntityTableCell>
                      <SettingsEntityTableCell>
                        <span
                          className={cn(
                            "inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium",
                            statusBadgeClass(host.status),
                          )}
                        >
                          {host.status_label || host.status}
                        </span>
                      </SettingsEntityTableCell>
                      <SettingsEntityTableCell>
                        {host.is_primary ? (
                          <span className="inline-flex items-center rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-800">
                            Primary
                          </span>
                        ) : (
                          "—"
                        )}
                      </SettingsEntityTableCell>
                      {canManage ? (
                        <SettingsEntityTableCell className="text-right">
                          <div className="inline-flex items-center justify-end gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
                            {host.status !== "active" ? (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 text-gray-500 hover:bg-gray-100 hover:text-gray-900"
                                disabled={verifyId === host.id}
                                onClick={() => verifyHost(host.id)}
                                aria-label="Verify"
                              >
                                {verifyId === host.id ? (
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                  <RefreshCw className="h-4 w-4" />
                                )}
                              </Button>
                            ) : null}
                            {!host.is_primary && host.status === "active" ? (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-8 px-2 text-xs text-gray-600 hover:bg-gray-100"
                                onClick={async () => {
                                  await apiClient.setWorkspacePublicHostPrimary(
                                    workspaceId,
                                    host.id,
                                  );
                                  await mutate();
                                  toast.success("Set as primary");
                                }}
                              >
                                Set primary
                              </Button>
                            ) : null}
                            <SettingsTableRowActions
                              onDelete={() => setDeleteTarget(host)}
                              deleteLabel="Delete"
                            />
                          </div>
                        </SettingsEntityTableCell>
                      ) : null}
                    </TableRow>
                    {host.dns ? (
                      <TableRow className="border-b border-gray-100 bg-gray-50/40 hover:bg-gray-50/40">
                        <TableCell
                          colSpan={colSpan}
                          className="px-5 py-3.5 align-middle text-sm text-gray-600"
                        >
                          <p className="mb-2 text-xs font-medium text-gray-700">
                            DNS records
                          </p>
                          <div className="space-y-2">
                            <CopyField
                              value={`${host.dns.cname_host} → ${host.dns.cname_target}`}
                            />
                            <CopyField
                              value={`${host.dns.txt_host} = ${host.dns.txt_value}`}
                            />
                          </div>
                        </TableCell>
                      </TableRow>
                    ) : null}
                  </Fragment>
                ))}
            </TableBody>
          </SettingsEntityTableShell>
        </div>
      </TooltipProvider>

      <Sheet open={sheetOpen} onOpenChange={handleSheetOpenChange}>
        <SheetContent className={settingsSheetContentClass}>
          <SheetHeader className={settingsSheetHeaderClass}>
            <SheetTitle className="text-base font-semibold text-gray-900">
              Add custom domain
            </SheetTitle>
          </SheetHeader>
          <div className={settingsSheetBodyClass}>
            <div>
              <FieldLabel htmlFor="hostname">Hostname</FieldLabel>
              <Input
                id="hostname"
                placeholder="forms.yourcompany.com"
                value={newHostname}
                onChange={(e) => setNewHostname(e.target.value)}
                className="h-10 rounded-lg border-gray-200"
              />
            </div>
            <div>
              <FieldLabel>Service</FieldLabel>
              <Select value={newServiceType} onValueChange={setNewServiceType}>
                <SelectTrigger className="h-10 rounded-lg border-gray-200">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PUBLIC_HOST_SERVICE_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <SheetFooter className={settingsSheetFooterClass}>
            <Button
              type="button"
              variant="outline"
              className="h-9 rounded-lg px-4 text-sm"
              onClick={() => setSheetOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              className="h-9 rounded-lg px-4 text-sm"
              onClick={createHost}
              disabled={creating || !newHostname.trim()}
            >
              {creating ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Adding…
                </>
              ) : (
                "Add domain"
              )}
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>

      <DeleteDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        onConfirm={deleteHost}
        title="Remove domain?"
        description={
          deleteTarget
            ? `${deleteTarget.hostname} will no longer serve your public pages.`
            : ""
        }
      />
    </SettingsLayout>
  );
}
