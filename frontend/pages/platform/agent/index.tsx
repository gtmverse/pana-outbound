// @ts-nocheck
import { useEffect, useState } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import PlatformLayout from "@/components/platform/platform-layout";
import PlatformRouteGuard from "@/components/platform/platform-route-guard";
import apiClient from "@/lib/apiClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

function ResearchAgentPage() {
  const { data: webhook, mutate: reloadWebhook } = useSWR("agent-webhook", () =>
    apiClient.fetch("/v1/platform/agent/webhook/"),
  );
  const { data: tokens, mutate: reloadTokens } = useSWR("agent-tokens", () =>
    apiClient.fetch("/v1/platform/agent/tokens/"),
  );
  const { data: metrics } = useSWR("agent-metrics", () =>
    apiClient.fetch("/v1/platform/agent/metrics/"),
  );
  const { data: access } = useSWR("platform-access", () => apiClient.getPlatformAccess());
  const { data: audits } = useSWR("agent-audit", () => apiClient.fetch("/v1/platform/agent/audit/"));
  const { data: deliveries } = useSWR("agent-deliveries", () =>
    apiClient.fetch("/v1/platform/agent/deliveries/"),
  );
  const { data: ingestAudits } = useSWR("agent-ingest-audits", () =>
    apiClient.fetch("/v1/platform/agent/ingest-audits/"),
  );
  const isAdmin = access?.role === "admin";
  const [url, setUrl] = useState("");
  const [secret, setSecret] = useState("");
  const [enabled, setEnabled] = useState(false);
  const [name, setName] = useState("");
  const [expiresOn, setExpiresOn] = useState("");
  const [allowedIps, setAllowedIps] = useState("");
  const [scopes, setScopes] = useState(["directory:ingest", "directory:read"]);
  const [freshToken, setFreshToken] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (webhook) setEnabled(Boolean(webhook.enabled));
  }, [webhook]);

  const saveWebhook = async () => {
    setBusy(true);
    try {
      await apiClient.fetch("/v1/platform/agent/webhook/", {
        method: "PUT",
        body: JSON.stringify({
          target_url: url || webhook?.target_url || "",
          enabled,
          event_types: ["discovery.thin_results", "directory.next_edition_needed"],
          signing_secret: secret,
        }),
      });
      setSecret("");
      await reloadWebhook();
      toast.success("Webhook settings saved");
    } catch (error) {
      toast.error(error?.message || "Could not save webhook settings");
    } finally {
      setBusy(false);
    }
  };

  const createToken = async () => {
    setBusy(true);
    try {
      const created = await apiClient.fetch("/v1/platform/agent/tokens/", {
        method: "POST",
        body: JSON.stringify({
          name,
          scopes,
          expires_at: expiresOn || null,
          allowed_ips: allowedIps
            .split(",")
            .map((item) => item.trim())
            .filter(Boolean),
        }),
      });
      setFreshToken(created.token || "");
      setName("");
      await reloadTokens();
      toast.success("Token created. Copy it now. It will not be shown again.");
    } catch (error) {
      toast.error(error?.message || "Could not create token");
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (id) => {
    if (!window.confirm("Revoke this service token? This cannot be undone.")) return;
    setBusy(true);
    try {
      await apiClient.fetch(`/v1/platform/agent/tokens/${id}/revoke/`, { method: "POST" });
      await reloadTokens();
      toast.success("Token revoked");
    } catch (error) {
      toast.error(error?.message || "Could not revoke token");
    } finally {
      setBusy(false);
    }
  };

  const toggleScope = (scope) => {
    setScopes((current) =>
      current.includes(scope) ? current.filter((item) => item !== scope) : [...current, scope],
    );
  };

  return (
    <PlatformRouteGuard>
      <PlatformLayout title="Research agent">
        <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-6">
          <div>
            <h1 className="text-xl font-semibold text-slate-900">Research agent</h1>
            <p className="mt-1 text-sm text-slate-600">
              Outgoing webhooks and service tokens for Grok Bot. Secrets are stored encrypted and are not shown again.
            </p>
          </div>

          <section className="grid gap-3 rounded-lg border border-slate-200 bg-white p-4 sm:grid-cols-4">
            <Metric label="Webhooks sent" value={metrics?.webhooks_sent ?? "—"} />
            <Metric label="Events ingested" value={metrics?.events_ingested ?? "—"} />
            <Metric label="Pending review" value={metrics?.events_pending ?? "—"} />
            <Metric
              label="Approval rate"
              value={metrics?.approval_rate == null ? "—" : `${Math.round(metrics.approval_rate * 100)}%`}
            />
          </section>

          <section className="rounded-lg border border-slate-200 bg-white p-4">
            <h2 className="font-medium text-slate-900">Outgoing webhook</h2>
            <p className="mt-1 text-sm text-slate-600">
              Master switch {webhook?.master_switch_enabled ? "is on" : "is off"} (`EXTERNAL_AGENT_WEBHOOK_ENABLED`).
              Secret source: {webhook?.secret_source || "missing"}. Ingest{" "}
              {webhook?.ingest_enabled ? "is enabled" : "is disabled"}.
            </p>
            {isAdmin ? (
            <div className="mt-3 grid gap-3">
              <Label>
                Target URL
                <Input
                  className="mt-1"
                  placeholder={webhook?.effective_target_url || "https://agent.example/hooks/pana"}
                  value={url}
                  onChange={(event) => setUrl(event.target.value)}
                  disabled={webhook?.target_url_from_env}
                />
              </Label>
              <Label>
                Signing secret
                <Input
                  className="mt-1"
                  type="password"
                  placeholder={webhook?.secret_configured ? "Configured. Enter a new secret to replace it." : "Set a signing secret"}
                  value={secret}
                  onChange={(event) => setSecret(event.target.value)}
                  autoComplete="new-password"
                />
              </Label>
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(event) => setEnabled(event.target.checked)}
                />
                Enabled in the admin record
              </label>
              <Button type="button" disabled={busy} onClick={saveWebhook}>
                Save webhook
              </Button>
            </div>
            ) : (
              <p className="mt-3 text-sm text-slate-500">Only platform admins can edit the webhook.</p>
            )}
          </section>

          <section className="rounded-lg border border-slate-200 bg-white p-4">
            <h2 className="font-medium text-slate-900">Service tokens</h2>
            {isAdmin ? (
            <div className="mt-3 flex flex-wrap items-end gap-3">
              <Label>
                Name
                <Input className="mt-1 w-56" value={name} onChange={(event) => setName(event.target.value)} />
              </Label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={scopes.includes("directory:ingest")}
                  onChange={() => toggleScope("directory:ingest")}
                />
                directory:ingest
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={scopes.includes("directory:read")}
                  onChange={() => toggleScope("directory:read")}
                />
                directory:read
              </label>
              <Label>
                Expires
                <Input className="mt-1 w-40" type="date" value={expiresOn} onChange={(event) => setExpiresOn(event.target.value)} />
              </Label>
              <Label>
                Allowed IPs
                <Input
                  className="mt-1 w-56"
                  placeholder="203.0.113.4, 10.0.0.0/8"
                  value={allowedIps}
                  onChange={(event) => setAllowedIps(event.target.value)}
                />
              </Label>
              <Button type="button" disabled={busy || !name.trim()} onClick={createToken}>
                Create token
              </Button>
            </div>
            ) : (
              <p className="mt-3 text-sm text-slate-500">Only platform admins can create tokens.</p>
            )}
            {freshToken ? (
              <p className="mt-3 break-all rounded-md bg-amber-50 p-3 text-sm text-amber-900">
                Copy this token now: {freshToken}
              </p>
            ) : null}
            <table className="mt-4 w-full text-left text-sm">
              <thead className="text-xs uppercase text-slate-500">
                <tr>
                  <th className="py-2">Name</th>
                  <th>Prefix</th>
                  <th>Scopes</th>
                  <th>Last used</th>
                  <th>Expires</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {(tokens?.results || []).map((token) => (
                  <tr key={token.id} className="border-t border-slate-100">
                    <td className="py-2">{token.name}</td>
                    <td>{token.token_prefix}</td>
                    <td>{(token.scopes || []).join(", ")}</td>
                    <td>{token.last_used_at || "—"}</td>
                    <td>{token.expires_at || "—"}</td>
                    <td>
                      {token.revoked ? (
                        <span className="text-slate-400">Revoked</span>
                      ) : (
                        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => revoke(token.id)}>
                          Revoke
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <AuditTable title="Admin audit" rows={audits?.results || []} columns={["action", "target_id", "created_at"]} />
          <AuditTable title="Webhook deliveries" rows={deliveries?.results || []} columns={["event_type", "status", "response_status_code", "created_at"]} />
          <AuditTable title="Ingest audits" rows={ingestAudits?.results || []} columns={["kind", "status", "http_status", "created_at"]} />
        </div>
      </PlatformLayout>
    </PlatformRouteGuard>
  );
}

function AuditTable({ title, rows, columns }) {
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4">
      <h2 className="font-medium text-slate-900">{title}</h2>
      <table className="mt-3 w-full text-left text-sm">
        <thead className="text-xs uppercase text-slate-500">
          <tr>
            {columns.map((column) => (
              <th key={column} className="py-2">{column.replaceAll("_", " ")}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td className="py-2 text-slate-400" colSpan={columns.length}>None yet</td>
            </tr>
          ) : rows.map((row) => (
            <tr key={row.id} className="border-t border-slate-100">
              {columns.map((column) => (
                <td key={column} className="py-2">{String(row[column] ?? "—")}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Metric({ label, value }) {
  return (
    <div>
      <div className="text-xs uppercase tracking-wide text-slate-500">{label}</div>
      <div className="text-lg font-semibold text-slate-900">{value}</div>
    </div>
  );
}

export default ResearchAgentPage;

ResearchAgentPage.getLayout = function getLayout(page) {
  return page;
};
