// @ts-nocheck
import { useEffect, useState } from "react";
import useSWR from "swr";
import { Loader2, RefreshCw } from "lucide-react";
import toast from "react-hot-toast";
import apiClient from "@/lib/apiClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export default function WebflowIntegrationPanel({ open, onOpenChange, onSynced }) {
  const { data, mutate, isLoading } = useSWR(
    open ? "platform-webflow-integration" : null,
    () => apiClient.getEventDirectorySheetIntegration(),
  );

  const [webflowToken, setWebflowToken] = useState("");
  const [webflowCollectionId, setWebflowCollectionId] = useState("");
  const [webflowLocaleId, setWebflowLocaleId] = useState("");
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncProgress, setSyncProgress] = useState("");
  const [lastPushSummary, setLastPushSummary] = useState(null);
  const [verifyingWebflow, setVerifyingWebflow] = useState(false);
  const [formInitialized, setFormInitialized] = useState(false);

  const status = data || {};
  const webflow = status.webflow || {};
  const wfStats = webflow.last_sync_stats || {};

  const loadForm = (nextStatus = status, nextWebflow = webflow) => {
    setWebflowToken("");
    setWebflowCollectionId(nextWebflow.collection_id || "");
    setWebflowLocaleId(nextWebflow.locale_id || "");
  };

  useEffect(() => {
    if (!open) {
      setFormInitialized(false);
      return;
    }
    if (data && !isLoading && !formInitialized) {
      loadForm(data, data.webflow || {});
      setFormInitialized(true);
    }
  }, [open, data, isLoading, formInitialized]);

  const effectiveWebflowCollectionId =
    webflowCollectionId.trim() || webflow.collection_id || "";
  const effectiveWebflowLocaleId =
    webflowLocaleId.trim() || webflow.locale_id || "";

  const handleOpenChange = (next) => {
    onOpenChange(next);
  };

  const handleSaveConfig = async () => {
    setSaving(true);
    try {
      const payload = {
        webflow_collection_id: webflowCollectionId.trim(),
        webflow_locale_id: webflowLocaleId.trim(),
      };
      if (webflowToken.trim()) {
        payload.webflow_site_token = webflowToken.trim();
      }
      await apiClient.updateEventDirectorySheetIntegration(payload);
      toast.success("Webflow settings saved");
      setWebflowToken("");
      const refreshed = await mutate();
      if (refreshed) {
        loadForm(refreshed, refreshed.webflow || {});
      }
    } catch (e) {
      toast.error(e?.message || "Failed to save settings");
    } finally {
      setSaving(false);
    }
  };

  const handleSync = async () => {
    setSyncing(true);
    setLastPushSummary(null);
    setSyncProgress("Starting Webflow push…");
    try {
      const syncPayload = { direction: "webflow" };
      if (webflowToken.trim()) {
        syncPayload.webflowSiteToken = webflowToken.trim();
      }
      if (effectiveWebflowCollectionId) {
        syncPayload.webflowCollectionId = effectiveWebflowCollectionId;
      }
      if (effectiveWebflowLocaleId) {
        syncPayload.webflowLocaleId = effectiveWebflowLocaleId;
      }
      const result = await apiClient.syncEventDirectorySheet(syncPayload);

      if (result?.queued || result?.webflow?.phase === "running") {
        toast.success(result?.message || "Webflow push started. Watching progress…");
        setSyncProgress("Pushing to Webflow in background…");
        const startedAt = Date.now();
        const maxMs = 30 * 60 * 1000;
        let finalStats = null;
        while (Date.now() - startedAt < maxMs) {
          await new Promise((r) => setTimeout(r, 2000));
          const statusData = await mutate();
          const stats = statusData?.webflow?.last_sync_stats || {};
          const phase = stats.phase;
          const processed = stats.processed || 0;
          const total = stats.total || result?.webflow?.total || 0;
          if (total) {
            setSyncProgress(
              `Pushing to Webflow… ${processed}/${total} events (${stats.created || 0} created, ${stats.updated || 0} updated)`,
            );
          }
          if (phase && phase !== "running") {
            finalStats = stats;
            break;
          }
        }
        if (!finalStats) {
          const msg =
            "Webflow push is still running in the background. Re-open this panel later to see results.";
          setLastPushSummary({ ok: false, message: msg });
          toast(msg, { duration: 8000 });
          return;
        }
        const created = finalStats.created || 0;
        const updated = finalStats.updated || 0;
        const published = finalStats.published || 0;
        const errorCount = finalStats.errors?.length || 0;
        if (
          finalStats.phase === "failed" ||
          (created === 0 && updated === 0 && errorCount > 0)
        ) {
          const first =
            finalStats.errors?.[0]?.error || statusData?.last_error || "unknown";
          const msg = `Webflow push failed. First error: ${first}`;
          setLastPushSummary({ ok: false, message: msg, wf: finalStats });
          toast.error(msg, { duration: 10000 });
        } else if (errorCount > 0) {
          const first = finalStats.errors[0]?.error || "unknown";
          const msg = `Webflow: ${created} created, ${updated} updated, ${published} published — ${errorCount} error(s). First: ${first}`;
          setLastPushSummary({ ok: false, message: msg, wf: finalStats });
          toast.error(msg, { duration: 10000 });
        } else {
          const msg = `Webflow: ${created} created, ${updated} updated, ${published} published`;
          setLastPushSummary({ ok: true, message: msg, wf: finalStats });
          toast.success(msg);
        }
        onSynced?.();
        return;
      }

      const wf = result?.webflow || {};
      if (wf.skipped) {
        toast.error(wf.reason || "Webflow sync was skipped. Save token and collection ID.");
      } else if (wf.errors?.length) {
        toast.error(
          `Webflow had ${wf.errors.length} error(s). First: ${wf.errors[0]?.error || "unknown"}`,
        );
      } else {
        toast.success(
          `Webflow: ${wf.created || 0} created, ${wf.updated || 0} updated, ${wf.published || 0} published`,
        );
      }
      await mutate();
      onSynced?.();
    } catch (e) {
      const msg = e?.message || "Sync failed";
      setLastPushSummary({ ok: false, message: msg });
      toast.error(msg, { duration: 10000 });
    } finally {
      setSyncing(false);
      setSyncProgress("");
    }
  };

  const handleVerifyWebflow = async () => {
    setVerifyingWebflow(true);
    try {
      const result = await apiClient.verifyEventDirectoryWebflowAccess({
        webflowSiteToken: webflowToken.trim() || undefined,
        webflowCollectionId: effectiveWebflowCollectionId || undefined,
        webflowLocaleId: effectiveWebflowLocaleId || undefined,
      });
      const v = result?.verify || {};
      if (v.collection_name) {
        const related = v.related_collections || {};
        const relatedCount = Object.keys(related).length;
        toast.success(
          relatedCount
            ? `Webflow OK: "${v.collection_name}" · ${relatedCount} related collection(s) linked`
            : `Webflow OK: "${v.collection_name}" (${v.field_count} fields)`,
        );
      } else if ((v.collections || []).length > 0) {
        const eventsCol = v.collections.find(
          (c) => (c.name || "").toLowerCase() === "events",
        );
        if (eventsCol?.id) {
          setWebflowCollectionId(eventsCol.id);
          toast.success(`Use Events collection ID: ${eventsCol.id}`);
        } else {
          toast(
            `Collections: ${v.collections.map((c) => `${c.name}: ${c.id}`).join(", ")}`,
            { duration: 8000 },
          );
        }
      } else {
        toast.success("Webflow access verified");
      }
      if (v.collection_id) {
        setWebflowCollectionId(v.collection_id);
      }
      const refreshed = await mutate();
      if (refreshed?.webflow?.collection_id) {
        setWebflowCollectionId(refreshed.webflow.collection_id);
      }
      if (refreshed?.webflow?.locale_id) {
        setWebflowLocaleId(refreshed.webflow.locale_id);
      }
    } catch (e) {
      toast.error(e?.message || "Webflow access check failed");
    } finally {
      setVerifyingWebflow(false);
    }
  };

  const hasWebflowToken = Boolean(webflow.has_site_token || webflowToken.trim());
  const hasWebflowCollection = Boolean(effectiveWebflowCollectionId);

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Webflow CMS</DialogTitle>
          <DialogDescription>
            Connect your Webflow site, then push events from this directory to
            the live Events collection (and related collections).
          </DialogDescription>
        </DialogHeader>

        {isLoading ? (
          <div className="flex justify-center py-8">
            <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
          </div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-md border border-gray-200 bg-gray-50 p-3 text-sm space-y-2">
              <p>
                Webflow:{" "}
                <span className="font-medium">
                  {webflow.connected ? "Connected" : "Not connected"}
                </span>
                {webflow.collection_id && (
                  <span className="ml-1 text-xs text-gray-500">
                    (collection {webflow.collection_id.slice(0, 8)}…)
                  </span>
                )}
              </p>
              {status.last_synced_at && (
                <p className="text-xs text-gray-600">
                  Last synced: {new Date(status.last_synced_at).toLocaleString()}
                </p>
              )}
              {(wfStats.created ||
                wfStats.updated ||
                wfStats.published ||
                wfStats.errors?.length ||
                wfStats.phase === "running") && (
                <p className="text-xs text-gray-600">
                  {wfStats.phase === "running"
                    ? `Webflow push in progress: ${wfStats.processed || 0}/${wfStats.total || "?"} · ${wfStats.created || 0} created, ${wfStats.updated || 0} updated`
                    : `Last Webflow sync: ${wfStats.created || 0} created, ${wfStats.updated || 0} updated, ${wfStats.published || 0} published${
                        wfStats.errors?.length
                          ? ` · ${wfStats.errors.length} error(s)`
                          : ""
                      }`}
                </p>
              )}
              {wfStats.errors?.length > 0 && (
                <p className="text-xs text-red-600 break-words">
                  {wfStats.errors[0]?.event}: {wfStats.errors[0]?.error}
                </p>
              )}
              {status.last_error && (
                <p className="text-xs text-red-600 break-words">{status.last_error}</p>
              )}
              {syncProgress && (
                <div className="flex items-center gap-2 text-xs text-violet-700">
                  <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                  <span>{syncProgress}</span>
                </div>
              )}
              {lastPushSummary && (
                <p
                  className={`text-xs break-words ${
                    lastPushSummary.ok ? "text-emerald-700" : "text-red-600"
                  }`}
                >
                  {lastPushSummary.message}
                </p>
              )}
            </div>

            <div className="rounded-md border border-gray-200 p-3 space-y-3">
              <p className="text-sm font-medium">Connection</p>
              <div>
                <Label>Site API token</Label>
                <Input
                  type="password"
                  value={webflowToken}
                  onChange={(e) => setWebflowToken(e.target.value)}
                  placeholder={
                    webflow.has_site_token
                      ? "Token saved — enter to replace"
                      : "Paste Webflow site token"
                  }
                />
                <p className="mt-1 text-xs text-muted-foreground">
                  Site settings → Apps &amp; integrations → API access. Scopes:
                  cms:read, cms:write, sites:publish.
                </p>
              </div>
              <div>
                <Label>Events collection ID</Label>
                <Input
                  value={webflowCollectionId}
                  onChange={(e) => setWebflowCollectionId(e.target.value)}
                  placeholder={
                    webflow.collection_id && !webflowCollectionId
                      ? `${webflow.collection_id.slice(0, 12)}… (saved)`
                      : "From Webflow CMS → Events → Collection settings"
                  }
                />
                <p className="mt-1 text-xs text-muted-foreground">
                  Open the <strong>Events</strong> collection. Related
                  collections (Locations, Industries, Formats, Audiences, Event
                  prices) are detected when you click Test Webflow access.
                </p>
              </div>
              {Object.keys(webflow.related_collections || {}).length > 0 && (
                <div className="rounded-md bg-gray-50 border border-gray-100 p-2 text-xs text-gray-700 space-y-1">
                  <p className="font-medium">Linked collections</p>
                  <ul className="list-disc pl-4 space-y-0.5">
                    <li>
                      Events:{" "}
                      <code className="text-[10px]">
                        {(webflow.collection_id || "").slice(0, 14) || "—"}
                        {(webflow.collection_id || "").length > 14 ? "…" : ""}
                      </code>
                    </li>
                    {Object.entries(webflow.related_collections).map(
                      ([key, id]) => (
                        <li key={key}>
                          <span className="capitalize">{key}</span>:{" "}
                          <code className="text-[10px]">
                            {String(id).slice(0, 14)}…
                          </code>
                        </li>
                      ),
                    )}
                  </ul>
                </div>
              )}
              <div>
                <Label>Locale ID (optional)</Label>
                <Input
                  value={webflowLocaleId}
                  onChange={(e) => setWebflowLocaleId(e.target.value)}
                  placeholder="Auto-detected if empty"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={handleSaveConfig} disabled={saving}>
                Save settings
              </Button>
              <Button
                variant="outline"
                onClick={handleVerifyWebflow}
                disabled={
                  verifyingWebflow ||
                  (!webflow.has_site_token && !webflowToken.trim())
                }
              >
                {verifyingWebflow ? "Checking…" : "Test Webflow access"}
              </Button>
              <Button
                onClick={handleSync}
                disabled={syncing || !hasWebflowToken || !hasWebflowCollection}
              >
                {syncing ? (
                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                ) : (
                  <RefreshCw className="mr-1.5 h-4 w-4" />
                )}
                {syncing ? "Pushing…" : "Push all to Webflow"}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
