import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import useSWR from "swr";
import toast from "react-hot-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { chiliPiperClient, chiliPiperStatusKey } from "@/lib/integrations/chiliPiper";

type Props = {
  workspaceId: string;
  /** Called after connect/disconnect/refresh so the parent's data refreshes. */
  onChanged?: () => void;
  /** Shows a "Configure" button linking to the Chili Piper settings page. */
  configureHref?: string;
};

/**
 * Card actions for Chili Piper on Settings → Integrations: connect with an API
 * key, show the key's last 4 and router count, refresh routers, disconnect.
 * The backend only lets workspace admins connect/disconnect.
 */
export function ChiliPiperSettingsActions({ workspaceId, onChanged, configureHref }: Props) {
  const { data: status, mutate } = useSWR(chiliPiperStatusKey(workspaceId), () =>
    chiliPiperClient.getStatus(workspaceId),
  );
  const [dialogOpen, setDialogOpen] = useState(false);
  const [apiKey, setApiKey] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const router = useRouter();

  const openDialog = () => {
    setApiKey("");
    setDialogOpen(true);
  };

  const handleConnect = async () => {
    const key = apiKey.trim();
    if (!key) {
      toast.error("Paste your Chili Piper API key");
      return;
    }
    setConnecting(true);
    try {
      const result = await chiliPiperClient.connect(workspaceId, key);
      setApiKey("");
      setDialogOpen(false);
      const count = result.routers.length;
      toast.success(
        `Chili Piper connected — ${count} router${count === 1 ? "" : "s"} found. Set up your field mappings.`,
      );
      (result.warnings || []).forEach((w) => toast.error(w, { duration: 8000 }));
      await mutate();
      onChanged?.();
      // Straight to the field mappings: from the integrations list, open the
      // config page; on the config page itself, it reloads with them in place.
      if (configureHref) void router.push(configureHref);
    } catch (error: any) {
      toast.error(error?.message || "Failed to connect Chili Piper");
    } finally {
      setConnecting(false);
    }
  };

  const handleDisconnect = async () => {
    if (!status?.connection_id) return;
    setDisconnecting(true);
    try {
      await chiliPiperClient.disconnect(status.connection_id);
      toast.success("Chili Piper disconnected");
      await mutate();
      onChanged?.();
    } catch (error: any) {
      toast.error(error?.message || "Failed to disconnect Chili Piper");
    } finally {
      setDisconnecting(false);
    }
  };

  const handleRefreshRouters = async () => {
    setRefreshing(true);
    try {
      const result = await chiliPiperClient.getRouters(workspaceId, true);
      const count = result.routers.length;
      toast.success(`${count} router${count === 1 ? "" : "s"} loaded`);
      result.warnings?.forEach((w) => toast.error(w));
      await mutate();
      onChanged?.();
    } catch (error: any) {
      toast.error(error?.message || "Failed to refresh routers");
      await mutate();
    } finally {
      setRefreshing(false);
    }
  };

  const connected = Boolean(status?.connected);
  const keyRejected = status?.status === "error" || status?.status === "expired";

  const dialog = (
    <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
      <DialogContent className="sm:max-w-md" {...({} as any)}>
        <DialogHeader className="space-y-2">
          <DialogTitle className="text-lg" {...({} as any)}>
            Connect Chili Piper
          </DialogTitle>
          <DialogDescription className="text-sm text-gray-500" {...({} as any)}>
            A Chili Piper admin creates the key in{" "}
            <strong>Command Center → Integrations → Credentials → API Access Tokens</strong>.
            It needs access to health ping, Concierge (read and schedule) and data fields — plus{" "}
            <strong>user.read</strong> if meetings should go on the lead owner&apos;s calendar.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div>
            <Label htmlFor="chili-piper-api-key">API key</Label>
            <Input
              id="chili-piper-api-key"
              type="password"
              autoComplete="off"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void handleConnect();
              }}
              className="mt-1"
            />
            <p className="mt-1.5 text-xs text-gray-500">
              The key is encrypted and never shown again — only its last 4 characters.
              After connecting you&apos;ll set up the field mappings.
            </p>
          </div>
        </div>

        <DialogFooter className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => setDialogOpen(false)}>
            Cancel
          </Button>
          <Button
            onClick={() => void handleConnect()}
            disabled={connecting || !apiKey.trim()}
            className="bg-primary text-primary-foreground hover:bg-primary/90"
          >
            {connecting ? "Verifying…" : "Connect"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  if (!connected) {
    return (
      <div className="space-y-2">
        <Button
          size="sm"
          variant="outline"
          onClick={openDialog}
          className="h-8 rounded-lg px-3 text-xs"
        >
          {keyRejected ? "Reconnect" : "Connect"}
        </Button>
        {keyRejected && status?.last_error ? (
          <p className="text-xs text-red-600">{status.last_error}</p>
        ) : null}
        {dialog}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Switch
          checked
          disabled={disconnecting}
          onCheckedChange={(checked) => {
            if (!checked) void handleDisconnect();
          }}
        />
        <Button
          size="sm"
          variant="outline"
          onClick={() => void handleRefreshRouters()}
          disabled={refreshing}
          className="h-8 rounded-lg px-3 text-xs"
        >
          {refreshing ? "Refreshing…" : "Refresh routers"}
        </Button>
        {configureHref ? (
          <Button size="sm" variant="outline" asChild className="h-8 rounded-lg px-3 text-xs">
            <Link href={configureHref}>Configure</Link>
          </Button>
        ) : null}
      </div>
      <p className="text-xs text-gray-500">
        Key •••• {status?.key_last4} · {status?.routers_count ?? 0} router
        {status?.routers_count === 1 ? "" : "s"}
      </p>
      {status?.catalog_errors && Object.keys(status.catalog_errors).length > 0 ? (
        <p className="text-xs text-amber-700">
          {Object.values(status.catalog_errors)[0]}
        </p>
      ) : null}
      {dialog}
    </div>
  );
}
