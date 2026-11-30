// @ts-nocheck
import { useState, useEffect, useCallback, useMemo } from "react";
import {
  Search,
  BadgeCheck,
  Info,
  Zap,
  Settings,
} from "lucide-react";
import { useRouter } from "next/router";
import SettingsLayout from "@/components/settings/settings-layout";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import apiClient from "@/lib/apiClient";
import useSWR, { mutate } from "swr";
import toast from "react-hot-toast";
import { workspacePath } from "@/lib/workspacePath";
import { getPlanSegmentFromMe } from "@/lib/authConfig";
import { SettingsEntityPageHeader } from "@/components/settings/settings-entity-ui";
import { IntegrationInfoDialog } from "@/components/integrations/IntegrationInfoDialog";
import { CrmSyncDialog } from "@/components/integrations/CrmSyncDialog";
import { CrmSyncCardStatus } from "@/components/integrations/CrmSyncCardStatus";
import { ChiliPiperSettingsActions } from "@/components/integrations/ChiliPiperSettingsActions";
import { TeamsChannelSelector } from "@/components/integrations/TeamsChannelSelector";
import { MailboxIntegrationsSection } from "@/components/integrations/MailboxIntegrationsSection";
import {
  AUTO_PUSH_CRM_PROVIDERS,
  CrmAutoPushCheckbox,
} from "@/components/integrations/CrmAutoPushCheckbox";
import { findConnection } from "@/lib/integrations/client";
import { ConnectLinkedInModal } from "@/components/linkedin-campaigns/ConnectLinkedInModal";
import { UserAvatar } from "@/components/ui/user-avatar";
import { useWorkspaceAdminSettingsAccess } from "@/lib/permissions";
import McpIntegrationTab from "@/components/integrations/McpIntegrationTab";
import {
  backendApiRoot,
  calendlyBackendCallbackUri,
  frontendOAuthRedirectUri,
  getIntegrationInfoContent,
  integrationsClient,
  INTEGRATION_LOGOS,
  isFrontendOAuthProvider,
  scopedWebhookUrl,
  storeOAuthSession,
  useActiveCrmSyncRuns,
  useIntegrations,
} from "@/lib/integrations";
import { getMeUserId } from "@/lib/meProfile";

function oauthConnectErrorMessage(
  query: Record<string, string | string[] | undefined>,
  providerKey: string,
  fallback: string,
): string {
  const raw = query[`${providerKey}_error`];
  const message = Array.isArray(raw) ? raw[0] : raw;
  return typeof message === "string" && message.trim() ? message : fallback;
}

function calendarAccountFromConnection(connection) {
  const config = connection?.config || {};
  const email =
    typeof config.calendar_email === "string" ? config.calendar_email.trim() : "";
  const name =
    typeof config.display_name === "string" ? config.display_name.trim() : "";
  if (!email && !name) return null;
  return { email, name };
}

function CalendarConnectedAccount({ connection }) {
  const account = calendarAccountFromConnection(connection);
  if (!account) return null;
  const label =
    account.name && account.email && account.name !== account.email
      ? `${account.name} · ${account.email}`
      : account.name || account.email;
  return (
    <div className="flex min-w-0 items-center gap-2">
      <UserAvatar
        size="xs"
        name={account.name || null}
        email={account.email || null}
        toneSeed={account.email || account.name}
      />
      <p className="min-w-0 truncate text-xs text-gray-500" title={label}>
        {label}
      </p>
    </div>
  );
}

const integrationCategories = [
  { id: "all", label: "All" },
  { id: "email", label: "Email" },
  { id: "calendar", label: "Calendar" },
  { id: "crm", label: "CRM" },
  { id: "campaign", label: "Campaign" },
  { id: "communication", label: "Alerts and notifications" },
  { id: "mcp", label: "MCP" },
];

export default function IntegrationsPage() {
  const router = useRouter();
  const [activeCategory, setActiveCategory] = useState("all");

  useEffect(() => {
    if (router.query.tab === "mcp" || router.query.category === "mcp") {
      setActiveCategory("mcp");
    }
  }, [router.query.tab, router.query.category]);

  const [searchQuery, setSearchQuery] = useState("");
  const [connecting, setConnecting] = useState(null);
  const [hubspotSyncOpen, setHubspotSyncOpen] = useState(false);
  const [hubspotSyncEventId, setHubspotSyncEventId] = useState("");
  const [hubspotSyncing, setHubspotSyncing] = useState(false);
  const [hubspotUseForAutoSync, setHubspotUseForAutoSync] = useState(false);
  const [attioSyncOpen, setAttioSyncOpen] = useState(false);
  const [attioSyncEventId, setAttioSyncEventId] = useState("");
  const [attioSyncing, setAttioSyncing] = useState(false);
  const [attioUseForAutoSync, setAttioUseForAutoSync] = useState(false);
  const [attioStats, setAttioStats] = useState<{ total_contacts: number; has_email_contacts: number } | null>(null);
  const [loadingAttioStats, setLoadingAttioStats] = useState(false);
  const [attioLimitType, setAttioLimitType] = useState<"all" | "100" | "200" | "custom">("all");
  const [attioCustomLimit, setAttioCustomLimit] = useState("");
  const [knowlarityConnectOpen, setKnowlarityConnectOpen] = useState(false);
  const [knowlarityNumber, setKnowlarityNumber] = useState("");
  const [knowlaritySrApiKey, setKnowlaritySrApiKey] = useState("");
  const [knowlarityXApiKey, setKnowlarityXApiKey] = useState("");
  const [knowlarityConnecting, setKnowlarityConnecting] = useState(false);
  const [infoProviderKey, setInfoProviderKey] = useState(null);
  const [pipedriveSyncOpen, setPipedriveSyncOpen] = useState(false);
  const [pipedriveSyncEventId, setPipedriveSyncEventId] = useState("");
  const [pipedriveSyncing, setPipedriveSyncing] = useState(false);
  const [salesforceSyncOpen, setSalesforceSyncOpen] = useState(false);
  const [salesforceSyncEventId, setSalesforceSyncEventId] = useState("");
  const [salesforceSyncing, setSalesforceSyncing] = useState(false);
  const [salesforceConnectOpen, setSalesforceConnectOpen] = useState(false);
  const [salesforceClientId, setSalesforceClientId] = useState("");
  const [salesforceClientSecret, setSalesforceClientSecret] = useState("");
  const [zohoCrmConnectOpen, setZohoCrmConnectOpen] = useState(false);
  const [zohoCrmApiDomain, setZohoCrmApiDomain] = useState("https://www.zohoapis.com");
  const [zohoCrmSyncOpen, setZohoCrmSyncOpen] = useState(false);
  const [zohoCrmSyncEventId, setZohoCrmSyncEventId] = useState("");
  const [zohoCrmSyncing, setZohoCrmSyncing] = useState(false);
  const [zohoCrmStats, setZohoCrmStats] = useState<{ total_contacts: number; has_email_contacts: number } | null>(null);
  const [loadingZohoCrmStats, setLoadingZohoCrmStats] = useState(false);
  const [zohoCrmLimitType, setZohoCrmLimitType] = useState<"all" | "100" | "200" | "custom">("all");
  const [zohoCrmCustomLimit, setZohoCrmCustomLimit] = useState("");
  const [zohoCrmUseForAutoSync, setZohoCrmUseForAutoSync] = useState(false);
  const [dynamicsConnectOpen, setDynamicsConnectOpen] = useState(false);
  const [dynamicsResourceUrl, setDynamicsResourceUrl] = useState("");
  const [dynamicsSyncOpen, setDynamicsSyncOpen] = useState(false);
  const [dynamicsSyncEventId, setDynamicsSyncEventId] = useState("");
  const [dynamicsSyncing, setDynamicsSyncing] = useState(false);
  const [teamsSelectorOpen, setTeamsSelectorOpen] = useState(false);
  const [dynamicsStats, setDynamicsStats] = useState<{ total_contacts: number; has_email_contacts: number } | null>(null);
  const [loadingDynamicsStats, setLoadingDynamicsStats] = useState(false);
  const [dynamicsLimitType, setDynamicsLimitType] = useState<"all" | "100" | "200" | "custom">("all");
  const [dynamicsCustomLimit, setDynamicsCustomLimit] = useState("");
  const [dynamicsUseForAutoSync, setDynamicsUseForAutoSync] = useState(false);
  // The connect flow itself lives in ConnectLinkedInModal, which reads its state
  // from the backend. Nothing about connection status is tracked here.
  const [linkedInConnectOpen, setLinkedInConnectOpen] = useState(false);

  // Fetch user data; prefer workspace from URL over active_workspace so integrations match the open workspace
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const rawWs = router.query.workspaceId;
  const pathWorkspaceId =
    typeof rawWs === "string"
      ? rawWs
      : Array.isArray(rawWs)
        ? rawWs[0]
        : undefined;
  const workspaceId = pathWorkspaceId || userData?.active_workspace?.id;
  const workspace = workspaceId ? { id: workspaceId } : undefined;
  const isIndividualPlan = getPlanSegmentFromMe(userData) === "individual";

  // Full workspace record — the WhatsApp master switch lives on it.
  const { data: workspaceSettings, mutate: mutateWorkspaceSettings } = useSWR(
    workspaceId ? `workspace-settings-${workspaceId}` : null,
    () => apiClient.getWorkspaceSettings(workspaceId),
  );
  const [savingWhatsAppToggle, setSavingWhatsAppToggle] = useState(false);

  const handleToggleWhatsApp = async (checked) => {
    setSavingWhatsAppToggle(true);
    try {
      await apiClient.updateWorkspaceSettings(workspaceId, {
        is_whatsapp_enabled: checked,
      });
      await mutateWorkspaceSettings();
      toast.success(
        checked
          ? "WhatsApp messaging turned on"
          : "WhatsApp messaging turned off — campaigns will not send",
      );
    } catch (err) {
      toast.error(err?.message || "Could not change the setting");
    } finally {
      setSavingWhatsAppToggle(false);
    }
  };
  const currentUserId = getMeUserId(userData);
  const { canManage } = useWorkspaceAdminSettingsAccess(userData, workspaceId);

  // Fetch active LinkedIn connection directly for the workspace
  const { data: linkedInConnectionsList, mutate: mutateLinkedInConnections } = useSWR(
    workspaceId ? [`linkedin-connections`, workspaceId] : null,
    () => apiClient.get(`/v1/${workspaceId}/linkedin-connections/`).then((res) => res.results ?? res.data ?? res ?? []),
  );
  const activeLinkedInConn = Array.isArray(linkedInConnectionsList)
    ? linkedInConnectionsList.find((c: any) => c.status === "connected")
    : null;


  const {
    displayProviders,
    connections,
    isConnected,
    mutate: mutateIntegrations,
    isCalendlyConnected,
    isGoogleCalendarConnected,
    isMicrosoftCalendarConnected,
    isHubSpotConnected,
    isAttioConnected,
    isPipedriveConnected,
    isSalesforceConnected,
    isKnowlarityConnected,
    isSlackConnected,
    isZohoCrmConnected,
    isDynamicsConnected,
    isTeamsConnected,
    isLinkedInConnected,
    linkedinConnection,
    calendlyConnection,
    googleCalendarConnection,
    microsoftCalendarConnection,
    hubspotConnection,
    attioConnection,
    pipedriveConnection,
    salesforceConnection,
    knowlarityConnection,
    slackConnection,
    zohoCrmConnection,
    dynamicsConnection,
    knowlarityStatus,
    hubspotStatus,
    attioStatus,
    pipedriveStatus,
    salesforceStatus,
    slackStatus,
    zohoCrmStatus,
    dynamicsStatus,
    teamsConnection,
    teamsStatus,
    whatsappStatus,
  } = useIntegrations(workspaceId, { userId: currentUserId });

  // Calendly is one connection per workspace (the team's paid account).
  const calendlyAccount = useMemo(() => {
    if (!calendlyConnection) return null;
    const config = (calendlyConnection.config ?? {}) as Record<string, unknown>;
    const name = typeof config.calendly_name === "string" ? config.calendly_name : "";
    const email = typeof config.calendly_email === "string" ? config.calendly_email : "";
    return {
      label: name || email || "Calendly account",
      email: name && email ? email : "",
      isMe: Boolean(currentUserId) && calendlyConnection.created_by_id === currentUserId,
    };
  }, [calendlyConnection, currentUserId]);

  const { getRunForProvider, mutate: mutateActiveSyncRuns } = useActiveCrmSyncRuns(
    workspaceId,
  );

  // Handle Calendly connection success from callback
  useEffect(() => {
    const raw = router.query.workspaceId;
    const ws =
      pathWorkspaceId ??
      workspace?.id ??
      (Array.isArray(raw) ? raw[0] : raw) ??
      (typeof raw === "string" ? raw : undefined);
    if (!ws) return;

    const integrationsPath = workspacePath(ws, "/settings/integrations");

    if (router.query.mailbox === "connected") {
      toast.success("Mailbox connected successfully!");
      mutate(`/mailbox-connections-${ws}`);
      router.replace(integrationsPath, undefined, { shallow: true });
    }
    if (router.query.mailbox === "error") {
      toast.error("Failed to connect mailbox");
      router.replace(integrationsPath, undefined, { shallow: true });
    }

    if (router.query.calendly === "connected") {
      toast.success("Calendly connected successfully!");
      mutateIntegrations();
      router.replace(integrationsPath, undefined, { shallow: true });
    }
    if (router.query.calendly === "already_connected") {
      toast.error(
        "Calendly is already connected for this workspace. Disconnect it first to connect a different account.",
      );
      mutateIntegrations();
      router.replace(integrationsPath, undefined, { shallow: true });
    }

    if (router.query.google_calendar === "connected") {
      toast.success("Google Calendar connected successfully!");
      mutateIntegrations();
      router.replace(integrationsPath, undefined, { shallow: true });
    }
    if (router.query.hubspot === "connected") {
      toast.success("HubSpot connected successfully!");
      mutateIntegrations();
      router.replace(integrationsPath, undefined, { shallow: true });
    }
    if (router.query.hubspot === "error") {
      toast.error(
        oauthConnectErrorMessage(router.query, "hubspot", "Failed to connect HubSpot"),
      );
      router.replace(integrationsPath, undefined, { shallow: true });
    }
    if (router.query.attio === "connected") {
      toast.success("Attio connected successfully!");
      mutateIntegrations();
      router.replace(integrationsPath, undefined, { shallow: true });
    }
    if (router.query.attio === "error") {
      toast.error(
        oauthConnectErrorMessage(router.query, "attio", "Failed to connect Attio"),
      );
      router.replace(integrationsPath, undefined, { shallow: true });
    }
    if (router.query.pipedrive === "connected") {
      toast.success("Pipedrive connected successfully!");
      mutateIntegrations();
      router.replace(integrationsPath, undefined, { shallow: true });
    }
    if (router.query.pipedrive === "error") {
      toast.error(
        oauthConnectErrorMessage(
          router.query,
          "pipedrive",
          "Failed to connect Pipedrive",
        ),
      );
      router.replace(integrationsPath, undefined, { shallow: true });
    }
    if (router.query.salesforce === "connected") {
      toast.success("Salesforce connected successfully!");
      mutateIntegrations();
      router.replace(integrationsPath, undefined, { shallow: true });
    }
    if (router.query.salesforce === "error") {
      toast.error(
        oauthConnectErrorMessage(
          router.query,
          "salesforce",
          "Failed to connect Salesforce",
        ),
      );
      router.replace(integrationsPath, undefined, { shallow: true });
    }
    if (router.query["google-calendar"] === "connected") {
      toast.success("Google Calendar connected successfully!");
      mutateIntegrations();
      router.replace(integrationsPath, undefined, { shallow: true });
    }
    if (router.query["google-calendar"] === "error") {
      toast.error(
        oauthConnectErrorMessage(
          router.query,
          "google_calendar",
          "Failed to connect Google Calendar",
        ),
      );
      router.replace(integrationsPath, undefined, { shallow: true });
    }
    if (router.query.slack === "connected") {
      toast.success("Slack connected successfully!");
      mutateIntegrations();
      router.replace(integrationsPath, undefined, { shallow: true });
    }
    if (router.query.slack === "error") {
      toast.error("Failed to connect Slack");
      router.replace(integrationsPath, undefined, { shallow: true });
    }
    if (router.query["zoho-crm"] === "connected") {
      toast.success("Zoho CRM connected successfully!");
      mutateIntegrations();
      router.replace(integrationsPath, undefined, { shallow: true });
    }
    if (router.query.teams === "connected") {
      toast.success("Teams connected successfully!");
      mutateIntegrations();
      setTeamsSelectorOpen(true);
      router.replace(integrationsPath, undefined, { shallow: true });
    }
    if (router.query["zoho-crm"] === "error") {
      toast.error(
        oauthConnectErrorMessage(
          router.query,
          "zoho-crm",
          "Failed to connect Zoho CRM",
        ),
      );
      router.replace(integrationsPath, undefined, { shallow: true });
    }
    if (router.query["microsoft-dynamics-365"] === "connected") {
      toast.success("Microsoft Dynamics 365 connected successfully!");
      mutateIntegrations();
      router.replace(integrationsPath, undefined, { shallow: true });
    }
    if (router.query["microsoft-dynamics-365"] === "error") {
      toast.error(
        oauthConnectErrorMessage(
          router.query,
          "microsoft-dynamics-365",
          "Failed to connect Microsoft Dynamics 365",
        ),
      );
      router.replace(integrationsPath, undefined, { shallow: true });
    }
    if (router.query.teams === "error") {
      toast.error("Failed to connect Teams");
      router.replace(integrationsPath, undefined, { shallow: true });
    }
    if (router.query["microsoft-calendar"] === "connected" || router.query.microsoft_calendar === "connected") {
      toast.success("Microsoft Calendar connected successfully!");
      mutateIntegrations();
      router.replace(integrationsPath, undefined, { shallow: true });
    }
    if (router.query["microsoft-calendar"] === "error" || router.query.microsoft_calendar === "error") {
      toast.error("Failed to connect Microsoft Calendar");
      router.replace(integrationsPath, undefined, { shallow: true });
    }
    if (router.query["microsoft-calendar"] === "connected" || router.query.microsoft_calendar === "connected") {
      toast.success("Microsoft Calendar connected successfully!");
      mutateIntegrations();
      router.replace(integrationsPath, undefined, { shallow: true });
    }
    if (router.query["microsoft-calendar"] === "error" || router.query.microsoft_calendar === "error") {
      toast.error("Failed to connect Microsoft Calendar");
      router.replace(integrationsPath, undefined, { shallow: true });
    }
  }, [
    router.query,
    router,
    mutateIntegrations,
    workspace?.id,
    pathWorkspaceId,
  ]);

  const handleConnectCalendly = async () => {
    setConnecting("calendly");
    try {
      if (!workspace?.id) {
        toast.error("Workspace not found");
        setConnecting(null);
        return;
      }
      const appDomain =
        typeof window !== "undefined"
          ? `${window.location.origin}${router.asPath.split("?")[0]}`
          : "";
      const response = await integrationsClient.startCalendlyConnect(
        workspace.id,
        {
          redirect_uri: calendlyBackendCallbackUri(),
          app_domain: appDomain || undefined,
        },
      );
      if (response?.auth_url) {
        window.location.href = response.auth_url;
      } else {
        toast.error("Failed to get Calendly connection URL");
        setConnecting(null);
      }
    } catch (error: any) {
      toast.error(error?.message || "Failed to connect Calendly");
      setConnecting(null);
    }
  };

  const handleDisconnectCalendly = async () => {
    try {
      if (!workspace?.id) return;
      await integrationsClient.disconnectProvider(workspace.id, "calendly");
      toast.success("Calendly disconnected");
      mutateIntegrations();
    } catch (error) {
      toast.error("Failed to disconnect Calendly");
    }
  };

  const handleSyncCalendly = async () => {
    if (!calendlyConnection?.id) {
      toast.error("Calendly is not connected");
      return;
    }
    try {
      const response = await integrationsClient.syncConnection(
        calendlyConnection.id,
      );
      toast.success(response?.message || "Synced successfully");
      mutateIntegrations();
    } catch (error: any) {
      toast.error(error?.message || "Failed to sync Calendly bookings");
    }
  };

  const handleConnectGoogleCalendar = async () => {
    setConnecting("google-calendar");
    try {
      if (!workspace?.id) {
        toast.error("Workspace not found");
        setConnecting(null);
        return;
      }

      const redirectUri = frontendOAuthRedirectUri("google-calendar");
      const response = await integrationsClient.startOAuthConnect(
        workspace.id,
        "google-calendar",
        {
          provider: "google",
          redirect_uri: redirectUri,
          app_domain: window.location.origin,
        },
      );

      if (response?.auth_url) {
        storeOAuthSession("google-calendar", workspace.id);
        window.location.href = response.auth_url;
      } else {
        toast.error("Failed to get Google Calendar connection URL");
        setConnecting(null);
      }
    } catch (error: any) {
      toast.error(error?.message || "Failed to connect Google Calendar");
      setConnecting(null);
    }
  };

  const handleDisconnectGoogleCalendar = async () => {
    try {
      if (!workspace?.id) return;
      await integrationsClient.disconnectProvider(
        workspace.id,
        "google-calendar",
        { userId: currentUserId },
      );
      toast.success("Google Calendar disconnected");
      mutateIntegrations();
    } catch {
      toast.error("Failed to disconnect Google Calendar");
    }
  };

  const handleConnectMicrosoftCalendar = async () => {
    setConnecting("microsoft-calendar");
    try {
      if (!workspace?.id) {
        toast.error("Workspace not found");
        setConnecting(null);
        return;
      }
      const redirectUri = frontendOAuthRedirectUri("microsoft-calendar");
      const response = await integrationsClient.startOAuthConnect(
        workspace.id,
        "microsoft-calendar",
        {
          provider: "microsoft",
          redirect_uri: redirectUri,
          app_domain: window.location.origin,
        },
      );
      if (response?.auth_url) {
        storeOAuthSession("microsoft-calendar", workspace.id);
        window.location.href = response.auth_url;
      } else {
        toast.error("Failed to get Microsoft Calendar connection URL");
        setConnecting(null);
      }
    } catch (error: any) {
      toast.error(error?.message || "Failed to connect Microsoft Calendar");
      setConnecting(null);
    }
  };

  const handleDisconnectMicrosoftCalendar = async () => {
    try {
      if (!workspace?.id) return;
      await integrationsClient.disconnectProvider(
        workspace.id,
        "microsoft-calendar",
        { userId: currentUserId },
      );
      toast.success("Microsoft Calendar disconnected");
      mutateIntegrations();
    } catch {
      toast.error("Failed to disconnect Microsoft Calendar");
    }
  };

  const handleConnectHubSpot = async () => {
    setConnecting("hubspot");
    try {
      if (!workspace?.id) {
        toast.error("Workspace not found");
        setConnecting(null);
        return;
      }
      const redirectUri = frontendOAuthRedirectUri("hubspot");
      const response = await integrationsClient.startOAuthConnect(
        workspace.id,
        "hubspot",
        {
          redirect_uri: redirectUri,
          app_domain: window.location.origin,
        },
      );
      if (response?.auth_url) {
        storeOAuthSession("hubspot", workspace.id);
        window.location.href = response.auth_url;
      } else {
        toast.error("Failed to get HubSpot connection URL");
        setConnecting(null);
      }
    } catch (error) {
      toast.error("Failed to connect HubSpot");
      setConnecting(null);
    }
  };

  const handleDisconnectHubSpot = async () => {
    try {
      if (!workspace?.id) return;
      await integrationsClient.disconnectProvider(workspace.id, "hubspot");
      toast.success("HubSpot disconnected");
      mutateIntegrations();
    } catch (error) {
      toast.error("Failed to disconnect HubSpot");
    }
  };

  const handleOpenHubspotSync = () => setHubspotSyncOpen(true);
  const handleHubspotSync = async () => {
    if (!hubspotConnection?.id || !hubspotSyncEventId) {
      toast.error("Please select an event");
      return;
    }
    setHubspotSyncing(true);
    try {
      const result = await integrationsClient.syncConnection(
        hubspotConnection.id,
        {
          event_id: hubspotSyncEventId,
          use_for_auto_sync: hubspotUseForAutoSync,
        },
      );
      toast.success(
        `Synced: ${result?.created ?? 0} created, ${result?.updated ?? 0} updated${result?.errors?.length ? `. ${result.errors.length} error(s).` : "."}`,
      );
      setHubspotSyncOpen(false);
      setHubspotSyncEventId("");
      setHubspotUseForAutoSync(false);
      if (hubspotUseForAutoSync) mutateIntegrations();
    } catch (error) {
      toast.error(error?.message || "Failed to sync HubSpot leads");
    } finally {
      setHubspotSyncing(false);
    }
  };

  const handleConnectAttio = async () => {
    setConnecting("attio");
    try {
      if (!workspace?.id) {
        toast.error("Workspace not found");
        setConnecting(null);
        return;
      }
      const redirectUri = frontendOAuthRedirectUri("attio");
      const response = await integrationsClient.startOAuthConnect(
        workspace.id,
        "attio",
        {
          redirect_uri: redirectUri,
          app_domain: window.location.origin,
        },
      );
      if (response?.auth_url) {
        storeOAuthSession("attio", workspace.id);
        window.location.href = response.auth_url;
      } else {
        toast.error("Failed to get Attio connection URL");
        setConnecting(null);
      }
    } catch (error) {
      toast.error("Failed to connect Attio");
      setConnecting(null);
    }
  };

  const handleDisconnectAttio = async () => {
    try {
      if (!workspace?.id) return;
      await integrationsClient.disconnectProvider(workspace.id, "attio");
      toast.success("Attio disconnected");
      mutateIntegrations();
    } catch (error) {
      toast.error("Failed to disconnect Attio");
    }
  };

  const fetchAttioStats = async () => {
    if (!workspace?.id) return;
    setLoadingAttioStats(true);
    try {
      const stats = await integrationsClient.getAttioStats(workspace.id);
      setAttioStats(stats);
    } catch (err) {
      console.error("Failed to fetch Attio stats", err);
    } finally {
      setLoadingAttioStats(false);
    }
  };

  const handleOpenAttioSync = () => {
    setAttioSyncOpen(true);
    void fetchAttioStats();
  };

  const handleAttioSync = async () => {
    if (!attioConnection?.id || !attioSyncEventId) {
      toast.error("Please select an event");
      return;
    }
    setAttioSyncing(true);
    try {
      let limit: number | undefined = undefined;
      if (attioLimitType === "100") limit = 100;
      else if (attioLimitType === "200") limit = 200;
      else if (attioLimitType === "custom") {
        const parsed = parseInt(attioCustomLimit, 10);
        if (!isNaN(parsed) && parsed > 0) {
          limit = parsed;
        }
      }

      await integrationsClient.syncConnection(
        attioConnection.id,
        {
          event_id: attioSyncEventId,
          limit,
          use_for_auto_sync: attioUseForAutoSync,
        },
        { background: true },
      );
      toast.success("Attio sync started in the background");
      setAttioSyncOpen(false);
      setAttioSyncEventId("");
      setAttioLimitType("all");
      setAttioCustomLimit("");
      setAttioUseForAutoSync(false);
      mutateIntegrations();
    } catch (error: any) {
      toast.error(error?.message || "Failed to start Attio sync");
    } finally {
      setAttioSyncing(false);
    }
  };

  const handleRegisterAttioWebhook = async () => {
    try {
      if (!workspace?.id) return;
      await integrationsClient.registerAttioWebhook(workspace.id, window.location.origin);
      toast.success("Attio webhook registered successfully!");
      mutateIntegrations();
    } catch (error) {
      toast.error(error?.message || "Failed to register Attio webhook");
    }
  };

  const handleConnectKnowlarity = () => {
    setKnowlarityNumber(knowlarityStatus?.knowlarity_number || "");
    setKnowlarityConnectOpen(true);
  };

  const handleSubmitKnowlarityConnect = async () => {
    if (!workspace?.id) {
      toast.error("Workspace not found");
      return;
    }
    if (!knowlarityNumber.trim() || !knowlaritySrApiKey.trim() || !knowlarityXApiKey.trim()) {
      toast.error("SR number and API keys are required");
      return;
    }
    setKnowlarityConnecting(true);
    try {
      const result = await integrationsClient.connectKnowlarity(workspace.id, {
        knowlarity_number: knowlarityNumber.trim(),
        sr_api_key: knowlaritySrApiKey.trim(),
        x_api_key: knowlarityXApiKey.trim(),
      });
      toast.success("Knowlarity connected");
      setKnowlarityConnectOpen(false);
      setKnowlaritySrApiKey("");
      setKnowlarityXApiKey("");
      mutateIntegrations();
      if (result?.webhook_url) {
        navigator.clipboard?.writeText(result.webhook_url).catch(() => { });
        toast.success("Webhook URL copied to clipboard");
      }
    } catch (error) {
      toast.error(error?.message || "Failed to connect Knowlarity");
    } finally {
      setKnowlarityConnecting(false);
    }
  };

  const handleDisconnectKnowlarity = async () => {
    try {
      if (!workspace?.id) return;
      await integrationsClient.disconnectProvider(workspace.id, "knowlarity");
      toast.success("Knowlarity disconnected");
      mutateIntegrations();
    } catch (error) {
      toast.error("Failed to disconnect Knowlarity");
    }
  };

  const handleConnectPipedrive = async () => {
    setConnecting("pipedrive");
    try {
      if (!workspace?.id) {
        toast.error("Workspace not found");
        setConnecting(null);
        return;
      }
      const redirectUri = frontendOAuthRedirectUri("pipedrive");
      const response = await integrationsClient.startOAuthConnect(
        workspace.id,
        "pipedrive",
        { redirect_uri: redirectUri },
      );
      if (response?.auth_url) {
        storeOAuthSession("pipedrive", workspace.id);
        window.location.href = response.auth_url;
      } else {
        toast.error("Failed to get Pipedrive connection URL");
        setConnecting(null);
      }
    } catch (error) {
      toast.error("Failed to connect Pipedrive");
      setConnecting(null);
    }
  };

  const handleDisconnectPipedrive = async () => {
    try {
      if (!workspace?.id) return;
      await integrationsClient.disconnectProvider(workspace.id, "pipedrive");
      toast.success("Pipedrive disconnected");
      mutateIntegrations();
    } catch (error) {
      toast.error("Failed to disconnect Pipedrive");
    }
  };

  const handleRegisterPipedriveWebhook = async () => {
    if (!workspace?.id) return;
    try {
      const webhookBase = backendApiRoot();
      const result = await integrationsClient.registerPipedriveWebhook(
        workspace.id,
        webhookBase,
      );
      if (result?.registered) {
        toast.success(
          "Pipedrive webhook registered — changes in Pipedrive will now auto-sync here",
        );
      } else {
        toast.error("Could not register webhook");
      }
    } catch (error: any) {
      toast.error(error?.message || "Failed to register Pipedrive webhook");
    }
  };

  const handlePipedriveSync = async () => {
    if (!pipedriveConnection?.id || !pipedriveSyncEventId) {
      toast.error("Please select an event");
      return;
    }
    setPipedriveSyncing(true);
    try {
      const result = await integrationsClient.syncConnection(
        pipedriveConnection.id,
        { event_id: pipedriveSyncEventId },
      );
      toast.success(
        `Synced: ${result?.created ?? 0} created, ${result?.updated ?? 0} updated${result?.errors?.length ? `. ${result.errors.length} error(s).` : "."}`,
      );
      setPipedriveSyncOpen(false);
      setPipedriveSyncEventId("");
    } catch (error: any) {
      toast.error(error?.message || "Failed to sync Pipedrive contacts");
    } finally {
      setPipedriveSyncing(false);
    }
  };

  const handleConnectSalesforce = () => {
    if (!workspace?.id) return;
    setSalesforceClientId("");
    setSalesforceClientSecret("");
    setSalesforceConnectOpen(true);
  };

  const handleSubmitSalesforceConnect = async () => {
    if (!workspace?.id) return;
    if (!salesforceClientId.trim() || !salesforceClientSecret.trim()) {
      toast.error("Enter your Salesforce Consumer Key and Consumer Secret");
      return;
    }

    setConnecting("salesforce");
    try {
      const redirectUri = frontendOAuthRedirectUri("salesforce");
      const result = await integrationsClient.startOAuthConnect(
        workspace.id,
        "salesforce",
        {
          redirect_uri: redirectUri,
          client_id: salesforceClientId.trim(),
          client_secret: salesforceClientSecret.trim(),
        },
      );
      if (result?.auth_url) {
        setSalesforceConnectOpen(false);
        setSalesforceClientSecret("");
        storeOAuthSession("salesforce", workspace.id);
        window.location.href = result.auth_url;
      } else {
        toast.error("Failed to get Salesforce connection URL");
        setConnecting(null);
      }
    } catch (error: any) {
      toast.error(error?.message || "Failed to connect Salesforce");
      setConnecting(null);
    }
  };

  const handleDisconnectSalesforce = async () => {
    if (!workspace?.id) return;
    try {
      await integrationsClient.disconnectProvider(workspace.id, "salesforce");
      toast.success("Salesforce disconnected");
      mutateIntegrations();
    } catch {
      toast.error("Failed to disconnect Salesforce");
    }
  };

  const handleSalesforceSync = async () => {
    if (!salesforceConnection?.id || !salesforceSyncEventId) {
      toast.error("Please select an event");
      return;
    }
    setSalesforceSyncing(true);
    try {
      const result = await integrationsClient.syncConnection(
        salesforceConnection.id,
        { event_id: salesforceSyncEventId },
      );
      toast.success(
        `Synced: ${result?.created ?? 0} created, ${result?.updated ?? 0} updated.`,
      );
      setSalesforceSyncOpen(false);
      setSalesforceSyncEventId("");
    } catch (error: any) {
      toast.error(error?.message || "Failed to sync Salesforce contacts");
    } finally {
      setSalesforceSyncing(false);
    }
  };

  const handleSetupSalesforceWebhook = async () => {
    if (!workspace?.id) return;
    try {
      const result = await integrationsClient.setupSalesforceWebhook(
        workspace.id,
        backendApiRoot(),
      );
      if (result?.setup) {
        toast.success("Salesforce auto-sync configured successfully");
      } else {
        const errMsg = result?.errors?.join("; ") || "Setup failed";
        toast.error(`Auto-sync setup: ${errMsg}`);
      }
    } catch (error: any) {
      toast.error(error?.message || "Failed to setup Salesforce auto-sync");
    }
  };

  const handleCopyKnowlarityWebhook = async () => {
    const url = knowlarityStatus?.webhook_url;
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Webhook URL copied");
    } catch {
      toast.error("Could not copy webhook URL");
    }
  };

  const handleConnectSlack = async () => {
    if (!workspace?.id) return;
    setConnecting("slack");
    try {
      const redirectUri = frontendOAuthRedirectUri("slack");
      const result = await integrationsClient.startOAuthConnect(
        workspace.id,
        "slack",
        { redirect_uri: redirectUri },
      );
      if (result?.auth_url) {
        storeOAuthSession("slack", workspace.id);
        window.location.href = result.auth_url;
      } else {
        toast.error("Failed to get Slack connection URL");
        setConnecting(null);
      }
    } catch (error) {
      toast.error("Failed to connect Slack");
      setConnecting(null);
    }
  };

  const handleDisconnectSlack = async () => {
    if (!workspace?.id) return;
    try {
      await integrationsClient.disconnectProvider(workspace.id, "slack");
      toast.success("Slack disconnected");
      mutateIntegrations();
    } catch {
      toast.error("Failed to disconnect Slack");
    }
  };

  const handleTestSlackNotification = async () => {
    if (!workspace?.id || !slackConnection?.config?.default_channel) {
      toast.error("Slack is not connected or default channel is missing");
      return;
    }
    try {
      const result = await integrationsClient.sendSlackTestNotification(
        workspace.id,
        slackConnection.config.default_channel,
        "Slack Integration Successful"
      );
      if (result?.sent) {
        toast.success("Test notification sent");
      } else {
        toast.error("Failed to send test notification");
      }
    } catch (error: any) {
      toast.error(error?.message || "Failed to send test notification");
    }
  };

  const handleConnectZohoCrm = () => {
    if (!workspace?.id) return;
    setZohoCrmApiDomain("https://www.zohoapis.com");
    setZohoCrmConnectOpen(true);
  };

  const handleSubmitZohoCrmConnect = async () => {
    if (!workspace?.id) return;
    setConnecting("zoho-crm");
    try {
      const redirectUri = frontendOAuthRedirectUri("zoho-crm");
      const result = await integrationsClient.startOAuthConnect(
        workspace.id,
        "zoho-crm",
        {
          redirect_uri: redirectUri,
          api_domain: zohoCrmApiDomain,
          app_domain: window.location.origin,
        },
      );
      if (result?.auth_url) {
        setZohoCrmConnectOpen(false);
        storeOAuthSession("zoho-crm", workspace.id);
        window.location.href = result.auth_url;
      } else {
        toast.error("Failed to get Zoho CRM connection URL");
        setConnecting(null);
      }
    } catch (error: any) {
      toast.error(error?.message || "Failed to connect Zoho CRM");
      setConnecting(null);
    }
  };

  const handleConnectTeams = async () => {
    if (!workspace?.id) return;
    setConnecting("teams");
    try {
      const redirectUri = frontendOAuthRedirectUri("teams");
      const result = await integrationsClient.startOAuthConnect(
        workspace.id,
        "teams",
        { redirect_uri: redirectUri },
      );
      if (result?.auth_url) {
        storeOAuthSession("teams", workspace.id);
        window.location.href = result.auth_url;
      } else {
        toast.error("Failed to get Teams connection URL");
        setConnecting(null);
      }
    } catch (error) {
      toast.error("Failed to connect Teams");
      setConnecting(null);
    }
  };

  const handleGenericOAuthConnect = async (providerKey: string) => {
    if (!workspace?.id || !isFrontendOAuthProvider(providerKey)) return;
    setConnecting(providerKey);
    try {
      const redirectUri = frontendOAuthRedirectUri(providerKey);
      const body: Record<string, unknown> = { redirect_uri: redirectUri };
      if (providerKey === "google-calendar") {
        body.provider = "google";
      }
      if (providerKey === "salesforce") {
        body.webhook_base_url = backendApiRoot();
      }
      const result = await integrationsClient.startOAuthConnect(
        workspace.id,
        providerKey,
        body,
      );
      if (result?.auth_url) {
        storeOAuthSession(providerKey, workspace.id);
        window.location.href = result.auth_url;
      } else {
        toast.error(`Failed to get ${providerKey} connection URL`);
        setConnecting(null);
      }
    } catch (error: any) {
      toast.error(error?.message || `Failed to connect ${providerKey}`);
      setConnecting(null);
    }
  };

  const handleGenericDisconnect = async (providerKey: string) => {
    if (!workspace?.id) return;
    try {
      await integrationsClient.disconnectProvider(workspace.id, providerKey);
      toast.success("Disconnected");
      mutateIntegrations();
    } catch {
      toast.error("Failed to disconnect");
    }
  };

  const handleDisconnectZohoCrm = async () => {
    if (!workspace?.id) return;
    try {
      await integrationsClient.disconnectProvider(workspace.id, "zoho-crm");
      toast.success("Zoho CRM disconnected");
      mutateIntegrations();
    } catch {
      toast.error("Failed to disconnect Zoho CRM");
    }
  };

  const fetchZohoCrmStats = async () => {
    if (!workspace?.id) return;
    setLoadingZohoCrmStats(true);
    try {
      const stats = await integrationsClient.getZohoCrmStats(workspace.id);
      setZohoCrmStats(stats);
    } catch (err) {
      console.error("Failed to fetch Zoho CRM stats", err);
    } finally {
      setLoadingZohoCrmStats(false);
    }
  };

  const handleZohoCrmSync = async () => {
    if (!zohoCrmConnection?.id || !zohoCrmSyncEventId) {
      toast.error("Please select an event");
      return;
    }
    setZohoCrmSyncing(true);
    try {
      let limit: number | undefined = undefined;
      if (zohoCrmLimitType === "100") limit = 100;
      else if (zohoCrmLimitType === "200") limit = 200;
      else if (zohoCrmLimitType === "custom") {
        const parsed = parseInt(zohoCrmCustomLimit, 10);
        if (!isNaN(parsed) && parsed > 0) {
          limit = parsed;
        }
      }

      await integrationsClient.syncConnection(
        zohoCrmConnection.id,
        {
          event_id: zohoCrmSyncEventId,
          limit,
          use_for_auto_sync: zohoCrmUseForAutoSync,
        },
        { background: true },
      );
      toast.success("Zoho CRM sync started in the background");
      setZohoCrmSyncOpen(false);
      setZohoCrmSyncEventId("");
      setZohoCrmLimitType("all");
      setZohoCrmCustomLimit("");
      setZohoCrmUseForAutoSync(false);
      mutateIntegrations();
    } catch (error: any) {
      toast.error(error?.message || "Failed to start Zoho CRM sync");
    } finally {
      setZohoCrmSyncing(false);
    }
  };

  const handleConnectDynamics = () => {
    if (!workspace?.id) return;
    setDynamicsResourceUrl("");
    setDynamicsConnectOpen(true);
  };

  const handleSubmitDynamicsConnect = async () => {
    if (!workspace?.id) return;
    if (!dynamicsResourceUrl.trim()) {
      toast.error("Dynamics 365 Environment URL is required");
      return;
    }
    let resourceUrl = dynamicsResourceUrl.trim();
    if (!/^https?:\/\//i.test(resourceUrl)) {
      resourceUrl = `https://${resourceUrl}`;
    }
    setConnecting("microsoft-dynamics-365");
    try {
      const redirectUri = frontendOAuthRedirectUri("microsoft-dynamics-365");
      const result = await integrationsClient.startOAuthConnect(
        workspace.id,
        "microsoft-dynamics-365",
        {
          redirect_uri: redirectUri,
          resource_url: resourceUrl,
          app_domain: window.location.origin,
        },
      );
      if (result?.auth_url) {
        setDynamicsConnectOpen(false);
        sessionStorage.setItem("dynamics_resource_url", resourceUrl);
        storeOAuthSession("microsoft-dynamics-365", workspace.id);
        window.location.href = result.auth_url;
      } else {
        toast.error("Failed to get Dynamics 365 connection URL");
        setConnecting(null);
      }
    } catch (error: any) {
      toast.error(error?.message || "Failed to connect Microsoft Dynamics 365");
      setConnecting(null);
    }
  };

  const handleDisconnectDynamics = async () => {
    if (!workspace?.id) return;
    try {
      await integrationsClient.disconnectProvider(workspace.id, "microsoft-dynamics-365");
      toast.success("Microsoft Dynamics 365 disconnected");
      mutateIntegrations();
    } catch {
      toast.error("Failed to disconnect Microsoft Dynamics 365");
    }
  };

  const fetchDynamicsStats = async () => {
    if (!workspace?.id) return;
    setLoadingDynamicsStats(true);
    try {
      const stats = await integrationsClient.getDynamicsStats(workspace.id);
      setDynamicsStats(stats);
    } catch (err) {
      console.error("Failed to fetch Dynamics stats", err);
    } finally {
      setLoadingDynamicsStats(false);
    }
  };

  const handleOpenDynamicsSync = () => {
    setDynamicsSyncOpen(true);
    void fetchDynamicsStats();
  };

  const handleDynamicsSync = async () => {
    if (!dynamicsConnection?.id || !dynamicsSyncEventId) {
      toast.error("Please select an event");
      return;
    }
    setDynamicsSyncing(true);
    try {
      let limit: number | undefined = undefined;
      if (dynamicsLimitType === "100") limit = 100;
      else if (dynamicsLimitType === "200") limit = 200;
      else if (dynamicsLimitType === "custom") {
        const parsed = parseInt(dynamicsCustomLimit, 10);
        if (!isNaN(parsed) && parsed > 0) {
          limit = parsed;
        }
      }

      await integrationsClient.syncConnection(
        dynamicsConnection.id,
        {
          event_id: dynamicsSyncEventId,
          limit,
          use_for_auto_sync: dynamicsUseForAutoSync,
        },
        { background: true },
      );
      toast.success("Microsoft Dynamics 365 sync started in the background");
      setDynamicsSyncOpen(false);
      setDynamicsSyncEventId("");
      setDynamicsLimitType("all");
      setDynamicsCustomLimit("");
      setDynamicsUseForAutoSync(false);
      mutateIntegrations();
    } catch (error: any) {
      toast.error(error?.message || "Failed to start Microsoft Dynamics 365 sync");
    } finally {
      setDynamicsSyncing(false);
    }
  };

  const handleRegisterZohoCrmWebhook = async () => {
    if (!workspace?.id || !zohoCrmConnection?.id) return;
    try {
      const webhookBase = backendApiRoot();
      const result = await integrationsClient.runConnectionAction(
        zohoCrmConnection.id,
        "register-webhook",
        { webhook_base_url: webhookBase }
      );
      if (result?.registered) {
        toast.success(
          "Zoho CRM webhook registered — changes in Zoho CRM will now auto-sync here",
        );
      } else {
        toast.error("Could not register webhook");
      }
    } catch (error: any) {
      toast.error(error?.message || "Failed to register Zoho CRM webhook");
    }
  };

  const handleDisconnectTeams = async () => {
    if (!workspace?.id) return;
    try {
      await integrationsClient.disconnectProvider(workspace.id, "teams");
      toast.success("Teams disconnected");
      mutateIntegrations();
    } catch {
      toast.error("Failed to disconnect Teams");
    }
  };

  const handleConnectLinkedIn = () => {
    setLinkedInConnectOpen(true);
  };

  const handleDisconnectLinkedIn = async () => {
    if (!workspaceId) return;
    try {
      const connId = linkedinConnection?.id || activeLinkedInConn?.id;
      if (connId) {
        await apiClient.post(`/v1/${workspaceId}/linkedin-connections/${connId}/disconnect/`);
      } else {
        await apiClient.post(`/v1/${workspaceId}/linkedin-connections/disconnect-active/`);
      }
      toast.success("LinkedIn disconnected");
      mutateIntegrations();
      mutateLinkedInConnections();
    } catch (err: any) {
      toast.error(err?.response?.data?.error || err?.message || "Failed to disconnect LinkedIn account");
    }
  };

  const { data: workspaceEvents = [] } = useSWR(
    (hubspotSyncOpen || pipedriveSyncOpen || salesforceSyncOpen || zohoCrmSyncOpen || attioSyncOpen || dynamicsSyncOpen) && workspace?.id
      ? [`workspace-events-${workspace.id}`, workspace.id]
      : null,
    () =>
      apiClient
        .get(`/v1/${workspace?.id}/events/`)
        .then((r) => r.results ?? r.data ?? r ?? []),
  );

  const allDisplayProviders = useMemo(() => {
    const list = [...(displayProviders || [])];
    if (!list.some((p) => p.id === "linkedin")) {
      list.push({
        id: "linkedin",
        name: "LinkedIn",
        provider: "LinkedIn",
        description:
          "Connect your LinkedIn profile to automate connection requests and send drip campaigns.",
        icon: "💼",
        logoUrl: "https://cdn.simpleicons.org/linkedin/0A66C2",
        category: "campaign",
        authType: "credentials",
      });
    }
    if (!list.some((p) => p.id === "mcp")) {
      list.push({
        id: "mcp",
        name: "MCP (Model Context Protocol)",
        provider: "MCP",
        description:
          "Connect Claude Desktop and ChatGPT to interact with your Pana Outbound workspace, leads, and events.",
        icon: "⚡",
        logoUrl: "",
        category: "mcp",
        authType: "credentials",
      });
    }
    return list;
  }, [displayProviders]);

  const visibleProviders = useMemo(() => {
    if (!isIndividualPlan) return allDisplayProviders;
    const calendar = allDisplayProviders.filter(
      (provider) => provider.id === "google-calendar",
    );
    if (calendar.length) return calendar;
    return [
      {
        id: "google-calendar",
        name: "Google Calendar",
        provider: "Google Calendar",
        description:
          "Sync events to Google Calendar and auto-create Google Meet links for demos.",
        icon: "📅",
        logoUrl: INTEGRATION_LOGOS["google-calendar"] || "",
        category: "calendar",
        authType: "oauth2",
      },
    ];
  }, [allDisplayProviders, isIndividualPlan]);

  const activeIntegrations =
    activeCategory === "all" || isIndividualPlan
      ? visibleProviders
      : visibleProviders.filter(
        (integration) => integration.category === activeCategory,
      );

  const filteredIntegrations = activeIntegrations.filter((integration) =>
    integration.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const isIntegrationConnected = useCallback(
    (id: string) => {
      if (id === "whatsapp") return true;
      return isConnected(id);
    },
    [isConnected],
  );

  const renderIntegrationActions = (integration: {
    id: string;
    name: string;
    authType?: string;
  }) => {
    if (integration.id === "calendly") {
      return isCalendlyConnected ? (
        <div className="flex flex-wrap items-center gap-2">
          <Switch
            checked
            onCheckedChange={(checked) => {
              if (!checked) handleDisconnectCalendly();
            }}
          />
          <Button
            size="sm"
            variant="outline"
            onClick={handleSyncCalendly}
            className="h-8 rounded-lg px-3 text-xs"
          >
            Sync
          </Button>
        </div>
      ) : (
        <Button
          size="sm"
          variant="outline"
          onClick={handleConnectCalendly}
          disabled={connecting === "calendly"}
          className="h-8 rounded-lg px-3 text-xs"
        >
          {connecting === "calendly" ? "Connecting…" : "Connect"}
        </Button>
      );
    }

    if (integration.id === "google-calendar") {
      return isGoogleCalendarConnected ? (
        <div className="space-y-2">
          <Switch
            checked
            onCheckedChange={(checked) => {
              if (!checked) handleDisconnectGoogleCalendar();
            }}
          />
          <CalendarConnectedAccount connection={googleCalendarConnection} />
        </div>
      ) : (
        <Button
          size="sm"
          variant="outline"
          onClick={handleConnectGoogleCalendar}
          disabled={connecting === "google-calendar"}
          className="h-8 rounded-lg px-3 text-xs"
        >
          {connecting === "google-calendar" ? "Connecting…" : "Connect"}
        </Button>
      );
    }

    if (integration.id === "microsoft-calendar") {
      return isMicrosoftCalendarConnected ? (
        <div className="space-y-2">
          <Switch
            checked
            onCheckedChange={(checked) => {
              if (!checked) handleDisconnectMicrosoftCalendar();
            }}
          />
          <CalendarConnectedAccount connection={microsoftCalendarConnection} />
        </div>
      ) : (
        <Button
          size="sm"
          variant="outline"
          onClick={handleConnectMicrosoftCalendar}
          disabled={connecting === "microsoft-calendar"}
          className="h-8 rounded-lg px-3 text-xs"
        >
          {connecting === "microsoft-calendar" ? "Connecting…" : "Connect"}
        </Button>
      );
    }

    if (integration.id === "hubspot") {
      return isHubSpotConnected ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Switch
              checked
              onCheckedChange={(checked) => {
                if (!checked) handleDisconnectHubSpot();
              }}
            />
            <Button
              size="sm"
              variant="outline"
              onClick={handleOpenHubspotSync}
              className="h-8 rounded-lg px-3 text-xs"
            >
              Sync leads
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={async () => {
                const url = scopedWebhookUrl("hubspot", workspace?.id || "");
                try {
                  await navigator.clipboard.writeText(url);
                  toast.success("HubSpot webhook URL copied");
                } catch {
                  toast.error("Could not copy webhook URL");
                }
              }}
              className="h-8 rounded-lg px-3 text-xs text-gray-600"
            >
              Copy webhook
            </Button>
          </div>
          <CrmSyncCardStatus run={getRunForProvider("hubspot")} />
          <p className="text-xs text-gray-500">
            Contacts need an email to sync with HubSpot (import and push).
          </p>
          {hubspotStatus?.auto_sync_event ? (
            <p className="text-xs text-gray-500">
              Auto-sync: {hubspotStatus.auto_sync_event.name}
            </p>
          ) : null}
        </div>
      ) : (
        <Button
          size="sm"
          variant="outline"
          onClick={handleConnectHubSpot}
          disabled={connecting === "hubspot"}
          className="h-8 rounded-lg px-3 text-xs"
        >
          {connecting === "hubspot" ? "Connecting…" : "Connect"}
        </Button>
      );
    }

    if (integration.id === "attio") {
      return isAttioConnected ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Switch
              checked
              onCheckedChange={(checked) => {
                if (!checked) handleDisconnectAttio();
              }}
            />
            <Button
              size="sm"
              variant="outline"
              onClick={handleOpenAttioSync}
              className="h-8 rounded-lg px-3 text-xs"
            >
              Sync leads
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={async () => {
                const url = scopedWebhookUrl("attio", workspace?.id || "");
                try {
                  await navigator.clipboard.writeText(url);
                  toast.success("Attio webhook URL copied");
                } catch {
                  toast.error("Could not copy webhook URL");
                }
              }}
              className="h-8 rounded-lg px-3 text-xs text-gray-600"
            >
              Copy webhook
            </Button>

          </div>
          {attioStatus?.auto_sync_event ? (
            <p className="text-xs text-gray-500">
              Auto-sync: {attioStatus.auto_sync_event.name}
            </p>
          ) : null}
        </div>
      ) : (
        <Button
          size="sm"
          variant="outline"
          onClick={handleConnectAttio}
          disabled={connecting === "attio"}
          className="h-8 rounded-lg px-3 text-xs"
        >
          {connecting === "attio" ? "Connecting…" : "Connect"}
        </Button>
      );
    }

    if (integration.id === "pipedrive") {
      return isPipedriveConnected ? (
        <div className="flex flex-wrap items-center gap-2">
          <Switch
            checked
            onCheckedChange={(checked) => {
              if (!checked) handleDisconnectPipedrive();
            }}
          />
          <Button
            size="sm"
            variant="outline"
            onClick={() => setPipedriveSyncOpen(true)}
            className="h-8 rounded-lg px-3 text-xs"
          >
            Sync contacts
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={async () => {
              const url = scopedWebhookUrl("pipedrive", workspace?.id || "");
              try {
                await navigator.clipboard.writeText(url);
                toast.success("Webhook URL copied");
              } catch {
                handleRegisterPipedriveWebhook();
              }
            }}
            className="h-8 rounded-lg px-3 text-xs text-gray-600"
          >
            Copy webhook
          </Button>
        </div>
      ) : (
        <Button
          size="sm"
          variant="outline"
          onClick={handleConnectPipedrive}
          disabled={connecting === "pipedrive"}
          className="h-8 rounded-lg px-3 text-xs"
        >
          {connecting === "pipedrive" ? "Connecting…" : "Connect"}
        </Button>
      );
    }

    if (integration.id === "salesforce") {
      return isSalesforceConnected ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Switch
              checked
              onCheckedChange={(checked) => {
                if (!checked) handleDisconnectSalesforce();
              }}
            />
            <Button
              size="sm"
              variant="outline"
              onClick={() => setSalesforceSyncOpen(true)}
              className="h-8 rounded-lg px-3 text-xs"
            >
              Sync contacts
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={handleSetupSalesforceWebhook}
              className={cn(
                "h-8 rounded-lg px-3 text-xs",
                salesforceStatus?.auto_sync_configured
                  ? "border-green-300 bg-green-50 text-green-700 hover:bg-green-100"
                  : "text-gray-600",
              )}
            >
              {salesforceStatus?.auto_sync_configured
                ? "Auto-sync on"
                : "Enable auto-sync"}
            </Button>
          </div>
          {salesforceStatus?.instance_url ? (
            <p className="text-xs text-gray-500">
              {salesforceStatus.instance_url.replace("https://", "")}
            </p>
          ) : null}
        </div>
      ) : (
        <Button
          size="sm"
          variant="outline"
          onClick={handleConnectSalesforce}
          disabled={connecting === "salesforce"}
          className="h-8 rounded-lg px-3 text-xs"
        >
          {connecting === "salesforce" ? "Connecting…" : "Connect"}
        </Button>
      );
    }

    if (integration.id === "knowlarity") {
      return isKnowlarityConnected ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Switch
              checked
              onCheckedChange={(checked) => {
                if (!checked) handleDisconnectKnowlarity();
              }}
            />
            <Button
              size="sm"
              variant="outline"
              onClick={handleCopyKnowlarityWebhook}
              className="h-8 rounded-lg px-3 text-xs"
            >
              Copy webhook URL
            </Button>
          </div>
          {knowlarityStatus?.knowlarity_number ? (
            <p className="text-xs text-gray-500">
              {knowlarityStatus.knowlarity_number}
            </p>
          ) : null}
        </div>
      ) : (
        <Button
          size="sm"
          variant="outline"
          onClick={handleConnectKnowlarity}
          disabled={knowlarityConnecting}
          className="h-8 rounded-lg px-3 text-xs"
        >
          Connect
        </Button>
      );
    }

    if (integration.id === "chili-piper") {
      return workspaceId ? (
        <ChiliPiperSettingsActions
          workspaceId={workspaceId}
          onChanged={() => void mutateIntegrations()}
          configureHref={workspacePath(workspaceId, "/settings/integrations/chili-piper")}
        />
      ) : null;
    }

    if (integration.id === "slack") {
      return isSlackConnected ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Switch
              checked
              onCheckedChange={(checked) => {
                if (!checked) handleDisconnectSlack();
              }}
            />
          </div>
          {slackConnection?.config?.default_channel_name ? (
            <p className="text-xs text-gray-500">
              Default Channel: {slackConnection.config.default_channel_name}
            </p>
          ) : null}
          {slackStatus?.connected_at ? (
            <p className="text-xs text-gray-500">
              Connected At: {new Date(slackStatus.connected_at).toLocaleDateString("en-GB", {
                day: "2-digit",
                month: "short",
                year: "numeric",
              })}
            </p>
          ) : null}
        </div>
      ) : (
        <Button
          size="sm"
          variant="outline"
          onClick={handleConnectSlack}
          disabled={connecting === "slack"}
          className="h-8 rounded-lg px-3 text-xs"
        >
          {connecting === "slack" ? "Connecting…" : "Connect"}
        </Button>
      );
    }

    if (integration.id === "whatsapp") {
      const whatsappOn = workspaceSettings?.is_whatsapp_enabled !== false;
      return (
        <div className="space-y-2">
          {/* The master switch used to be database-only, so a workspace with it
              off looked healthy while every campaign silently sent nothing. */}
          <div className="flex flex-wrap items-center gap-2">
            <Switch
              checked={whatsappOn}
              disabled={savingWhatsAppToggle}
              onCheckedChange={handleToggleWhatsApp}
              aria-label="WhatsApp messaging"
            />
            {whatsappOn ? (
              <>
                <BadgeCheck
                  className="h-4 w-4 shrink-0 text-emerald-500"
                  aria-label="Active"
                />
                <span className="text-sm font-medium text-emerald-700">
                  Active
                </span>
              </>
            ) : (
              <span className="text-sm font-medium text-amber-700">
                Off — campaigns will not send
              </span>
            )}
          </div>
          {!whatsappOn ? (
            <p className="text-xs text-amber-700">
              Active campaigns stay active but send nothing, and new sign-ups do
              not join. Turn this back on to resume.
            </p>
          ) : null}
          {whatsappStatus?.masked_number ? (
            <p className="text-xs text-gray-500">
              Sender: {whatsappStatus.masked_number}
            </p>
          ) : null}
          {/* Every workspace sends from one shared platform number. Showing it
              beside a green "Active" tick and nothing else read as "this is your
              number", which organisers then told their attendees to expect. */}
          {whatsappStatus?.is_shared_number ? (
            <p className="text-xs text-gray-500">
              This is a shared sending number, not your own WhatsApp Business
              number. Recipients will not see it as your company, and the daily
              sending limit is shared with other workspaces.
            </p>
          ) : null}
          {whatsappStatus?.last_message_at ? (
            <p className="text-xs text-gray-500">
              Last message sent: {new Date(whatsappStatus.last_message_at).toLocaleDateString("en-GB", {
                day: "2-digit",
                month: "short",
                year: "numeric",
              })}
            </p>
          ) : null}
        </div>
      );
    }

    if (integration.id === "zoho-crm") {
      return isZohoCrmConnected ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Switch
              checked
              onCheckedChange={(checked) => {
                if (!checked) handleDisconnectZohoCrm();
              }}
            />
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setZohoCrmSyncOpen(true);
                void fetchZohoCrmStats();
              }}
              className="h-8 rounded-lg px-3 text-xs"
            >
              Sync leads
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={async () => {
                const url = scopedWebhookUrl("zoho-crm", workspace?.id || "");
                try {
                  await navigator.clipboard.writeText(url);
                  toast.success("Webhook URL copied");
                } catch {
                  handleRegisterZohoCrmWebhook();
                }
              }}
              className="h-8 rounded-lg px-3 text-xs text-gray-600"
            >
              Copy webhook
            </Button>
          </div>
          {zohoCrmStatus?.api_domain ? (
            <p className="text-xs text-gray-500">
              API Domain: {zohoCrmStatus.api_domain.replace("https://", "")}
            </p>
          ) : null}
        </div>
      ) : (
        <Button
          size="sm"
          variant="outline"
          onClick={handleConnectZohoCrm}
          disabled={connecting === "zoho-crm"}
          className="h-8 rounded-lg px-3 text-xs"
        >
          {connecting === "zoho-crm" ? "Connecting…" : "Connect"}
        </Button>
      );
    }

    if (integration.id === "teams") {
      return isTeamsConnected ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Switch
              checked
              onCheckedChange={(checked) => {
                if (!checked) handleDisconnectTeams();
              }}
            />
            <Button
              variant="outline"
              size="sm"
              onClick={() => setTeamsSelectorOpen(true)}
              className="h-7 text-xs"
            >
              Change channel
            </Button>
          </div>
          {teamsConnection?.config?.default_team_name && teamsConnection?.config?.default_channel_name ? (
            <p className="text-xs text-gray-500">
              Channel: {teamsConnection.config.default_team_name} &gt; {teamsConnection.config.default_channel_name}
            </p>
          ) : teamsConnection?.config?.default_channel_name ? (
            <p className="text-xs text-gray-500">
              Default Channel: {teamsConnection.config.default_channel_name}
            </p>
          ) : null}
          {teamsStatus?.connected_at ? (
            <p className="text-xs text-gray-500">
              Connected At: {new Date(teamsStatus.connected_at).toLocaleDateString("en-GB", {
                day: "2-digit",
                month: "short",
                year: "numeric",
              })}
            </p>
          ) : null}
        </div>
      ) : (
        <Button
          size="sm"
          variant="outline"
          onClick={handleConnectTeams}
          disabled={connecting === "teams"}
          className="h-8 rounded-lg px-3 text-xs"
        >
          {connecting === "teams" ? "Connecting…" : "Connect"}
        </Button>
      );
    }

    if (integration.id === "microsoft-dynamics-365") {
      return isDynamicsConnected ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Switch
              checked
              onCheckedChange={(checked) => {
                if (!checked) handleDisconnectDynamics();
              }}
            />
            <Button
              size="sm"
              variant="outline"
              onClick={handleOpenDynamicsSync}
              className="h-8 rounded-lg px-3 text-xs"
            >
              Sync leads
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={async () => {
                const url = scopedWebhookUrl("microsoft-dynamics-365", workspace?.id || "");
                try {
                  await navigator.clipboard.writeText(url);
                  toast.success("Webhook URL copied");
                } catch {
                  toast.error("Failed to copy webhook URL");
                }
              }}
              className="h-8 rounded-lg px-3 text-xs text-gray-600"
            >
              Copy webhook
            </Button>
          </div>
          {dynamicsStatus?.resource_url ? (
            <p className="text-xs text-gray-500">
              Resource: {dynamicsStatus.resource_url.replace("https://", "")}
            </p>
          ) : null}
        </div>
      ) : (
        <Button
          size="sm"
          variant="outline"
          onClick={handleConnectDynamics}
          disabled={connecting === "microsoft-dynamics-365"}
          className="h-8 rounded-lg px-3 text-xs"
        >
          {connecting === "microsoft-dynamics-365" ? "Connecting…" : "Connect"}
        </Button>
      );
    }

    if (integration.id === "linkedin") {
      // Connected strictly per the backend's own connection records — never
      // inferred from a request having succeeded at some earlier point.
      const isConnectedAccount = Boolean(activeLinkedInConn);
      return (
        <div className="flex flex-wrap items-center gap-3">
          <Switch
            checked={isConnectedAccount}
            className="data-[state=checked]:bg-orange-500"
            onCheckedChange={(checked) => {
              if (checked) {
                handleConnectLinkedIn();
              } else {
                void handleDisconnectLinkedIn().then(() => {
                  void mutateLinkedInConnections();
                });
              }
            }}
          />
          {isConnectedAccount && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => router.push(workspacePath(workspaceId, "/linkedin-campaigns"))}
              className="h-8 rounded-full px-4 text-xs gap-1.5"
            >
              <Settings className="h-3.5 w-3.5 text-foreground" />
              Account Center
            </Button>
          )}
        </div>
      );
    }

    if (
      isFrontendOAuthProvider(integration.id) &&
      isIntegrationConnected(integration.id)
    ) {
      return (
        <Switch
          checked
          onCheckedChange={(checked) => {
            if (!checked) void handleGenericDisconnect(integration.id);
          }}
        />
      );
    }

    if (
      isFrontendOAuthProvider(integration.id) &&
      !isIntegrationConnected(integration.id)
    ) {
      return (
        <Button
          size="sm"
          variant="outline"
          onClick={() => void handleGenericOAuthConnect(integration.id)}
          disabled={connecting === integration.id}
          className="h-8 rounded-lg px-3 text-xs"
        >
          {connecting === integration.id ? "Connecting…" : "Connect"}
        </Button>
      );
    }

    if (integration.id === "mcp") {
      return (
        <Button
          size="sm"
          variant="outline"
          onClick={() => setActiveCategory("mcp")}
          className="h-8 rounded-lg px-3 text-xs"
        >
          Configure
        </Button>
      );
    }

    return null;
  };

  return (
    <SettingsLayout
      activeSection="/settings/integrations"
      contentClassName="flex min-h-0 flex-col overflow-hidden"
    >
      <div className="mx-auto flex h-full min-h-0 w-full max-w-6xl flex-col px-8 pt-8">
        <div className="shrink-0">
          <SettingsEntityPageHeader
            title="Integrations"
            subtitle={
              isIndividualPlan
                ? "Connect Google Calendar for meetings and Meet links."
                : "See and manage all integrations."
            }
          />
        </div>

        <div className={cn("mt-2 flex min-h-0 flex-1", isIndividualPlan ? "" : "gap-10")}>
          {isIndividualPlan ? null : (
          <aside className="w-56 shrink-0 self-start">
            <div className="relative mb-4">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400"
                aria-hidden
              />
              <Input
                type="search"
                placeholder="Search integrations..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="h-9 rounded-lg border-gray-200 pl-9 text-sm"
              />
            </div>
            <nav className="space-y-0.5">
              {integrationCategories.map((category) => {
                const isActive = activeCategory === category.id;
                return (
                  <button
                    key={category.id}
                    type="button"
                    onClick={() => setActiveCategory(category.id)}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-[13px] font-normal transition-colors",
                      isActive
                        ? "bg-orange-50 font-medium text-orange-600 dark:bg-orange-950/30 dark:text-orange-400"
                        : "text-gray-900 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-zinc-800",
                    )}
                  >
                    <span>{category.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
          )}

          <div className="min-h-0 min-w-0 flex-1 overflow-y-auto pb-8">
            {activeCategory === "mcp" ? (
              <McpIntegrationTab workspaceId={workspaceId} />
            ) : (
              <>
                {searchQuery.trim() ? (
                  <h3 className="mb-4 text-base font-semibold text-gray-900">
                    Search results
                  </h3>
                ) : null}

                {!isIndividualPlan &&
                (activeCategory === "all" || activeCategory === "email") &&
                !searchQuery.trim() ? (
                  <div className="mb-8">
                    <MailboxIntegrationsSection
                      workspaceId={workspaceId}
                      canManage={canManage}
                    />
                  </div>
                ) : null}

                {filteredIntegrations.length > 0 ? (
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    {filteredIntegrations.map((integration) => {
                      const connected = isIntegrationConnected(integration.id);
                      const logoSrc =
                        INTEGRATION_LOGOS[integration.id] || integration.logoUrl;
                      return (
                        <div
                          key={integration.id}
                          className="group flex flex-col rounded-xl border border-gray-200 bg-white p-5 transition-colors hover:border-gray-300"
                        >
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex min-w-0 items-center gap-3">
                              <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-gray-100 bg-white">
                                {logoSrc ? (
                                  <img
                                    src={logoSrc}
                                    alt=""
                                    className={cn(
                                      "object-contain",
                                      integration.id === "zoho-crm" ? "h-8 w-8" : "h-6 w-6"
                                    )}
                                  />
                                ) : (
                                  <span className="text-xl leading-none">{integration.icon}</span>
                                )}
                              </div>
                              <div className="flex min-w-0 items-center gap-1.5">
                                <h4 className="text-sm font-semibold leading-none text-gray-900">
                                  {integration.name}
                                </h4>
                                {connected ? (
                                  <BadgeCheck
                                    className="h-4 w-4 shrink-0 text-emerald-500"
                                    aria-label="Connected"
                                  />
                                ) : null}
                              </div>
                            </div>
                            {getIntegrationInfoContent(integration.id) ? (
                              <button
                                type="button"
                                onClick={() => setInfoProviderKey(integration.id)}
                                aria-label={`${integration.name} info`}
                                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-gray-400 opacity-0 transition-all hover:bg-gray-50 hover:text-gray-700 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-300 group-hover:opacity-100"
                              >
                                <Info className="h-3.5 w-3.5" aria-hidden />
                              </button>
                            ) : null}
                          </div>

                          <p className="mt-3 flex-1 text-sm leading-relaxed text-gray-600">
                            {integration.description}
                          </p>

                          {integration.id === "calendly" && calendlyAccount ? (
                            <div className="mt-3">
                              <p className="text-xs font-medium text-gray-500">Connected account</p>
                              <div className="mt-1.5 flex min-w-0 items-center gap-1.5 text-xs text-gray-700">
                                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
                                <span className="truncate font-medium">{calendlyAccount.label}</span>
                                {calendlyAccount.email ? (
                                  <span className="truncate text-gray-400">{calendlyAccount.email}</span>
                                ) : null}
                                {calendlyAccount.isMe ? (
                                  <span className="shrink-0 rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-medium text-gray-600">
                                    You
                                  </span>
                                ) : null}
                              </div>
                            </div>
                          ) : null}

                          {connected && AUTO_PUSH_CRM_PROVIDERS.has(integration.id) ? (() => {
                            const crmConnection = findConnection(connections, integration.id);
                            return crmConnection ? (
                              <CrmAutoPushCheckbox
                                workspaceId={workspaceId}
                                connection={crmConnection}
                                crmName={integration.name}
                                canManage={canManage}
                              />
                            ) : null;
                          })() : null}

                          <div className="mt-4 border-t border-gray-100 pt-4">
                            {renderIntegrationActions(integration)}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-gray-200 bg-gray-50/50 px-6 py-12 text-center">
                    <p className="text-sm text-gray-500">
                      {searchQuery.trim()
                        ? `No integrations match "${searchQuery}"`
                        : "No integrations in this category"}
                    </p>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      <IntegrationInfoDialog
        open={Boolean(infoProviderKey)}
        onOpenChange={(open) => {
          if (!open) setInfoProviderKey(null);
        }}
        providerKey={infoProviderKey}
      />

      <CrmSyncDialog
        open={hubspotSyncOpen}
        onOpenChange={setHubspotSyncOpen}
        connectionId={hubspotConnection?.id || ""}
        providerLabel="HubSpot"
        workspaceEvents={Array.isArray(workspaceEvents) ? workspaceEvents : []}
        showAutoSyncOption={true}
        autoSyncEnabled={hubspotUseForAutoSync}
        onAutoSyncChange={setHubspotUseForAutoSync}
        onSuccess={() => {
          mutateIntegrations();
          mutateActiveSyncRuns();
        }}
      />
      <Dialog open={attioSyncOpen} onOpenChange={setAttioSyncOpen}>
        <DialogContent className="sm:max-w-md" {...({} as any)}>
          <DialogHeader className="space-y-2">
            <DialogTitle className="text-lg" {...({} as any)}>
              Sync Attio leads
            </DialogTitle>
            <DialogDescription className="text-sm text-gray-500" {...({} as any)}>
              Choose an event and how many CRM records to import. Processing runs
              in the background — you can start other CRM syncs while this runs.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="rounded-lg border border-amber-100 bg-amber-50/50 p-4 text-sm text-amber-900 space-y-2">
              {loadingAttioStats ? (
                <p className="text-gray-500 animate-pulse">Loading Attio contacts statistics...</p>
              ) : attioStats ? (
                <>
                  <p className="font-normal text-amber-800">
                    <span className="font-semibold text-amber-900">
                      {attioStats.has_email_contacts} contacts
                    </span>{" "}
                    with email can be imported (of {attioStats.total_contacts} total in Attio).
                  </p>
                  <p className="text-xs font-normal text-amber-800">
                    You will import up to{" "}
                    <span className="font-bold text-amber-950">
                      {(() => {
                        const emailContacts = attioStats.has_email_contacts;
                        if (attioLimitType === "all") return emailContacts;
                        if (attioLimitType === "100") return Math.min(100, emailContacts);
                        if (attioLimitType === "200") return Math.min(200, emailContacts);
                        if (attioLimitType === "custom") {
                          const parsed = parseInt(attioCustomLimit, 10);
                          return !isNaN(parsed) && parsed > 0 ? Math.min(parsed, emailContacts) : 0;
                        }
                        return 0;
                      })()}
                    </span>{" "}
                    records.
                  </p>
                  <p className="text-xs text-amber-700 font-normal">
                    Attio contacts without an email address are skipped during import.
                  </p>
                </>
              ) : (
                <p className="text-gray-500">Could not retrieve contact stats from Attio.</p>
              )}
            </div>

            <div>
              <Label htmlFor="attio-event" className="text-sm font-semibold text-gray-700">
                Event (from this app)
              </Label>
              <select
                id="attio-event"
                className="mt-2 w-full rounded-md border border-gray-300 px-3 py-2 text-sm bg-white"
                value={attioSyncEventId}
                onChange={(e) => setAttioSyncEventId(e.target.value)}
              >
                <option value="">Select an event</option>
                {Array.isArray(workspaceEvents) &&
                  workspaceEvents.map((ev: { id: string; name: string }) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.name}
                    </option>
                  ))}
              </select>
              {Array.isArray(workspaceEvents) && workspaceEvents.length === 0 && (
                <p className="mt-2 text-sm text-amber-600">
                  No events yet. Create an event in <strong>Events</strong> first,
                  then come back to sync.
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label className="text-sm font-semibold text-gray-700">
                How many records to sync?
              </Label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setAttioLimitType("all")}
                  className={`rounded-lg border px-3 py-2.5 text-sm font-medium transition-all ${attioLimitType === "all"
                      ? "border-orange-500 bg-orange-50/30 text-orange-600 font-semibold ring-1 ring-orange-500"
                      : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                    }`}
                >
                  All available
                </button>
                <button
                  type="button"
                  onClick={() => setAttioLimitType("100")}
                  className={`rounded-lg border px-3 py-2.5 text-sm font-medium transition-all ${attioLimitType === "100"
                      ? "border-orange-500 bg-orange-50/30 text-orange-600 font-semibold ring-1 ring-orange-500"
                      : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                    }`}
                >
                  First 100
                </button>
                <button
                  type="button"
                  onClick={() => setAttioLimitType("200")}
                  className={`rounded-lg border px-3 py-2.5 text-sm font-medium transition-all ${attioLimitType === "200"
                      ? "border-orange-500 bg-orange-50/30 text-orange-600 font-semibold ring-1 ring-orange-500"
                      : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                    }`}
                >
                  First 200
                </button>
                <button
                  type="button"
                  onClick={() => setAttioLimitType("custom")}
                  className={`rounded-lg border px-3 py-2.5 text-sm font-medium transition-all ${attioLimitType === "custom"
                      ? "border-orange-500 bg-orange-50/30 text-orange-600 font-semibold ring-1 ring-orange-500"
                      : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                    }`}
                >
                  Custom amount
                </button>
              </div>
              {attioLimitType === "custom" && (
                <div className="mt-2 transition-all">
                  <Input
                    type="number"
                    value={attioCustomLimit}
                    onChange={(e) => setAttioCustomLimit(e.target.value)}
                    placeholder="e.g. 500"
                    className="w-full rounded-md border-gray-300 px-3 py-2 text-sm"
                  />
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 pt-2">
              <input
                type="checkbox"
                id="attio-auto-sync"
                checked={attioUseForAutoSync}
                onChange={(e) => setAttioUseForAutoSync(e.target.checked)}
                className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary cursor-pointer"
              />
              <Label
                htmlFor="attio-auto-sync"
                className="text-sm font-normal cursor-pointer select-none"
              >
                Use this event for automatic sync (every 30 min)
              </Label>
            </div>
          </div>
          <DialogFooter className="flex justify-end gap-2 pt-2">
            <Button
              variant="outline"
              onClick={() => setAttioSyncOpen(false)}
            >
              Cancel
            </Button>
            <Button
              onClick={handleAttioSync}
              disabled={!attioSyncEventId || attioSyncing || loadingAttioStats}
              className="bg-orange-500 text-white hover:bg-orange-600 active:bg-orange-700 disabled:bg-orange-300 transition-colors"
            >
              {attioSyncing ? "Syncing..." : "Start sync"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={pipedriveSyncOpen} onOpenChange={setPipedriveSyncOpen}>
        {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
        <DialogContent className="sm:max-w-md" {...({} as any)}>
          <DialogHeader className="space-y-2">
            <DialogTitle className="text-lg" {...({} as any)}>
              Sync Pipedrive contacts
            </DialogTitle>
            <DialogDescription
              className="text-sm text-gray-500"
              {...({} as any)}
            >
              Choose an event to attach synced Pipedrive contacts to. New
              contacts will be created as leads; existing leads by email will be
              updated.
            </DialogDescription>
          </DialogHeader>
          <div className="py-4">
            <Label htmlFor="pipedrive-event">Event (from this app)</Label>
            <select
              id="pipedrive-event"
              className="mt-2 w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
              value={pipedriveSyncEventId}
              onChange={(e) => setPipedriveSyncEventId(e.target.value)}
            >
              <option value="">Select an event</option>
              {Array.isArray(workspaceEvents) &&
                workspaceEvents.map((ev: { id: string; name: string }) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.name}
                  </option>
                ))}
            </select>
            {Array.isArray(workspaceEvents) && workspaceEvents.length === 0 && (
              <p className="mt-2 text-sm text-amber-600">
                No events yet. Create an event in <strong>Events</strong> first,
                then come back to sync.
              </p>
            )}
          </div>
          <DialogFooter className="flex justify-end gap-2">
            <Button
              variant="outline"
              onClick={() => setPipedriveSyncOpen(false)}
            >
              Cancel
            </Button>
            <Button
              onClick={handlePipedriveSync}
              disabled={!pipedriveSyncEventId || pipedriveSyncing}
              className="bg-primary text-primary-foreground hover:bg-primary/90"
            >
              {pipedriveSyncing ? "Syncing..." : "Sync"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={salesforceSyncOpen} onOpenChange={setSalesforceSyncOpen}>
        {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
        <DialogContent className="sm:max-w-md" {...({} as any)}>
          <DialogHeader className="space-y-2">
            <DialogTitle className="text-lg" {...({} as any)}>
              Sync Salesforce contacts
            </DialogTitle>
            <DialogDescription
              className="text-sm text-gray-500"
              {...({} as any)}
            >
              Choose an event to attach synced Salesforce contacts to. New
              contacts will be created as leads; existing leads by email will be
              updated.
            </DialogDescription>
          </DialogHeader>
          <div className="py-4">
            <Label htmlFor="salesforce-event">Event (from this app)</Label>
            <select
              id="salesforce-event"
              className="mt-2 w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
              value={salesforceSyncEventId}
              onChange={(e) => setSalesforceSyncEventId(e.target.value)}
            >
              <option value="">Select an event</option>
              {Array.isArray(workspaceEvents) &&
                workspaceEvents.map((ev: { id: string; name: string }) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.name}
                  </option>
                ))}
            </select>
            {Array.isArray(workspaceEvents) && workspaceEvents.length === 0 && (
              <p className="mt-2 text-sm text-amber-600">
                No events yet. Create an event in <strong>Events</strong> first,
                then come back to sync.
              </p>
            )}
          </div>
          <DialogFooter className="flex justify-end gap-2">
            <Button
              variant="outline"
              onClick={() => setSalesforceSyncOpen(false)}
            >
              Cancel
            </Button>
            <Button
              onClick={handleSalesforceSync}
              disabled={!salesforceSyncEventId || salesforceSyncing}
              className="bg-primary text-primary-foreground hover:bg-primary/90"
            >
              {salesforceSyncing ? "Syncing..." : "Sync"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={salesforceConnectOpen} onOpenChange={setSalesforceConnectOpen}>
        <DialogContent className="sm:max-w-md" {...({} as any)}>
          <DialogHeader className="space-y-2">
            <DialogTitle className="text-lg" {...({} as any)}>
              Connect Salesforce
            </DialogTitle>
            <DialogDescription className="text-sm text-gray-500" {...({} as any)}>
              Each workspace uses its own Salesforce Connected App. Create one in
              your customer&apos;s Salesforce org, then paste the Consumer Key and
              Secret here.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-600">
              <p className="font-medium text-gray-700">Callback URL (in Salesforce)</p>
              <p className="mt-1 break-all font-mono">
                {typeof window !== "undefined"
                  ? frontendOAuthRedirectUri("salesforce")
                  : "https://YOUR_APP/auth/oauth/callback?provider=salesforce"}
              </p>
            </div>
            <div>
              <Label htmlFor="salesforce-client-id">Consumer Key</Label>
              <Input
                id="salesforce-client-id"
                value={salesforceClientId}
                onChange={(e) => setSalesforceClientId(e.target.value)}
                placeholder="3MVG9..."
                className="mt-1"
              />
            </div>
            <div>
              <Label htmlFor="salesforce-client-secret">Consumer Secret</Label>
              <Input
                id="salesforce-client-secret"
                type="password"
                value={salesforceClientSecret}
                onChange={(e) => setSalesforceClientSecret(e.target.value)}
                className="mt-1"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSalesforceConnectOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={handleSubmitSalesforceConnect}
              disabled={connecting === "salesforce"}
              className="bg-primary text-primary-foreground hover:bg-primary/90"
            >
              {connecting === "salesforce" ? "Redirecting…" : "Continue to Salesforce"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={knowlarityConnectOpen} onOpenChange={setKnowlarityConnectOpen}>
        <DialogContent className="sm:max-w-md" {...({} as any)}>
          <DialogHeader className="space-y-2">
            <DialogTitle className="text-lg" {...({} as any)}>
              Connect Knowlarity
            </DialogTitle>
            <DialogDescription className="text-sm text-gray-500" {...({} as any)}>
              Enter your SuperReceptionist number and API credentials from the{" "}
              <a
                href="https://developer.knowlarity.com/"
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary underline"
              >
                Knowlarity developer portal
              </a>
              . When a call ends, a lead is created with the caller phone and call
              status in the <strong>Call Status</strong> custom field.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div>
              <Label htmlFor="knowlarity-number">SuperReceptionist number</Label>
              <Input
                id="knowlarity-number"
                placeholder="+91XXXXXXXXXX"
                value={knowlarityNumber}
                onChange={(e) => setKnowlarityNumber(e.target.value)}
                className="mt-1"
              />
            </div>
            <div>
              <Label htmlFor="knowlarity-sr-key">SR API key (Authorization)</Label>
              <Input
                id="knowlarity-sr-key"
                type="password"
                value={knowlaritySrApiKey}
                onChange={(e) => setKnowlaritySrApiKey(e.target.value)}
                className="mt-1"
              />
            </div>
            <div>
              <Label htmlFor="knowlarity-x-key">x-api-key</Label>
              <Input
                id="knowlarity-x-key"
                type="password"
                value={knowlarityXApiKey}
                onChange={(e) => setKnowlarityXApiKey(e.target.value)}
                className="mt-1"
              />
            </div>
          </div>
          <DialogFooter className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setKnowlarityConnectOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={handleSubmitKnowlarityConnect}
              disabled={knowlarityConnecting}
              className="bg-primary text-primary-foreground hover:bg-primary/90"
            >
              {knowlarityConnecting ? "Connecting..." : "Connect"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={zohoCrmConnectOpen} onOpenChange={setZohoCrmConnectOpen}>
        <DialogContent className="sm:max-w-md" {...({} as any)}>
          <DialogHeader className="space-y-2">
            <DialogTitle className="text-lg" {...({} as any)}>
              Connect Zoho CRM
            </DialogTitle>
            <DialogDescription className="text-sm text-gray-500" {...({} as any)}>
              Select your Zoho Data Center region to redirect to the authorization page.
            </DialogDescription>
          </DialogHeader>
          <div className="py-4">
            <Label htmlFor="zoho-datacenter">Zoho Data Center</Label>
            <select
              id="zoho-datacenter"
              className="mt-2 w-full rounded-md border border-gray-300 px-3 py-2 text-sm bg-white"
              value={zohoCrmApiDomain}
              onChange={(e) => setZohoCrmApiDomain(e.target.value)}
            >
              <option value="https://www.zohoapis.com">US (.com)</option>
              <option value="https://www.zohoapis.eu">Europe (.eu)</option>
              <option value="https://www.zohoapis.in">India (.in)</option>
              <option value="https://www.zohoapis.com.cn">China (.com.cn)</option>
              <option value="https://www.zohoapis.com.au">Australia (.com.au)</option>
              <option value="https://www.zohoapis.jp">Japan (.jp)</option>
            </select>
          </div>
          <DialogFooter className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setZohoCrmConnectOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={handleSubmitZohoCrmConnect}
              disabled={connecting === "zoho-crm"}
              className="bg-primary text-primary-foreground hover:bg-primary/90"
            >
              {connecting === "zoho-crm" ? "Redirecting…" : "Continue to Zoho"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={zohoCrmSyncOpen} onOpenChange={setZohoCrmSyncOpen}>
        <DialogContent className="sm:max-w-md" {...({} as any)}>
          <DialogHeader className="space-y-2">
            <DialogTitle className="text-lg" {...({} as any)}>
              Sync Zoho CRM contacts
            </DialogTitle>
            <DialogDescription className="text-sm text-gray-500" {...({} as any)}>
              Choose an event and how many CRM records to import. Processing runs
              in the background — you can start other CRM syncs while this runs.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="rounded-lg border border-amber-100 bg-amber-50/50 p-4 text-sm text-amber-900 space-y-2">
              {loadingZohoCrmStats ? (
                <p className="text-gray-500 animate-pulse">Loading Zoho CRM contacts statistics...</p>
              ) : zohoCrmStats ? (
                <>
                  <p className="font-normal text-amber-800">
                    <span className="font-semibold text-amber-900">
                      {zohoCrmStats.has_email_contacts} contacts
                    </span>{" "}
                    with email can be imported (of {zohoCrmStats.total_contacts} total in Zoho CRM).
                  </p>
                  <p className="text-xs font-normal text-amber-800">
                    You will import up to{" "}
                    <span className="font-bold text-amber-950">
                      {(() => {
                        const emailContacts = zohoCrmStats.has_email_contacts;
                        if (zohoCrmLimitType === "all") return emailContacts;
                        if (zohoCrmLimitType === "100") return Math.min(100, emailContacts);
                        if (zohoCrmLimitType === "200") return Math.min(200, emailContacts);
                        if (zohoCrmLimitType === "custom") {
                          const parsed = parseInt(zohoCrmCustomLimit, 10);
                          return !isNaN(parsed) && parsed > 0 ? Math.min(parsed, emailContacts) : 0;
                        }
                        return 0;
                      })()}
                    </span>{" "}
                    records.
                  </p>
                  <p className="text-xs text-amber-700 font-normal">
                    Zoho CRM contacts without an email address are skipped during import.
                  </p>
                </>
              ) : (
                <p className="text-gray-500">Could not retrieve contact stats from Zoho CRM.</p>
              )}
            </div>

            <div>
              <Label htmlFor="zoho-event" className="text-sm font-semibold text-gray-700">
                Event (from this app)
              </Label>
              <select
                id="zoho-event"
                className="mt-2 w-full rounded-md border border-gray-300 px-3 py-2 text-sm bg-white"
                value={zohoCrmSyncEventId}
                onChange={(e) => setZohoCrmSyncEventId(e.target.value)}
              >
                <option value="">Select an event</option>
                {Array.isArray(workspaceEvents) &&
                  workspaceEvents.map((ev: { id: string; name: string }) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.name}
                    </option>
                  ))}
              </select>
              {Array.isArray(workspaceEvents) && workspaceEvents.length === 0 && (
                <p className="mt-2 text-sm text-amber-600">
                  No events yet. Create an event in <strong>Events</strong> first,
                  then come back to sync.
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label className="text-sm font-semibold text-gray-700">
                How many records to sync?
              </Label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setZohoCrmLimitType("all")}
                  className={`rounded-lg border px-3 py-2.5 text-sm font-medium transition-all ${zohoCrmLimitType === "all"
                      ? "border-orange-500 bg-orange-50/30 text-orange-600 font-semibold ring-1 ring-orange-500"
                      : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                    }`}
                >
                  All available
                </button>
                <button
                  type="button"
                  onClick={() => setZohoCrmLimitType("100")}
                  className={`rounded-lg border px-3 py-2.5 text-sm font-medium transition-all ${zohoCrmLimitType === "100"
                      ? "border-orange-500 bg-orange-50/30 text-orange-600 font-semibold ring-1 ring-orange-500"
                      : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                    }`}
                >
                  First 100
                </button>
                <button
                  type="button"
                  onClick={() => setZohoCrmLimitType("200")}
                  className={`rounded-lg border px-3 py-2.5 text-sm font-medium transition-all ${zohoCrmLimitType === "200"
                      ? "border-orange-500 bg-orange-50/30 text-orange-600 font-semibold ring-1 ring-orange-500"
                      : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                    }`}
                >
                  First 200
                </button>
                <button
                  type="button"
                  onClick={() => setZohoCrmLimitType("custom")}
                  className={`rounded-lg border px-3 py-2.5 text-sm font-medium transition-all ${zohoCrmLimitType === "custom"
                      ? "border-orange-500 bg-orange-50/30 text-orange-600 font-semibold ring-1 ring-orange-500"
                      : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                    }`}
                >
                  Custom amount
                </button>
              </div>
              {zohoCrmLimitType === "custom" && (
                <div className="mt-2 transition-all">
                  <Input
                    type="number"
                    value={zohoCrmCustomLimit}
                    onChange={(e) => setZohoCrmCustomLimit(e.target.value)}
                    placeholder="e.g. 500"
                    className="w-full rounded-md border-gray-300 px-3 py-2 text-sm"
                  />
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 pt-2">
              <input
                type="checkbox"
                id="zoho-auto-sync"
                checked={zohoCrmUseForAutoSync}
                onChange={(e) => setZohoCrmUseForAutoSync(e.target.checked)}
                className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary cursor-pointer"
              />
              <Label
                htmlFor="zoho-auto-sync"
                className="text-sm font-normal cursor-pointer select-none"
              >
                Use this event for automatic sync (every 30 min)
              </Label>
            </div>
          </div>
          <DialogFooter className="flex justify-end gap-2 pt-2">
            <Button
              variant="outline"
              onClick={() => setZohoCrmSyncOpen(false)}
            >
              Cancel
            </Button>
            <Button
              onClick={handleZohoCrmSync}
              disabled={!zohoCrmSyncEventId || zohoCrmSyncing || loadingZohoCrmStats}
              className="bg-orange-500 text-white hover:bg-orange-600 active:bg-orange-700 disabled:bg-orange-300 transition-colors"
            >
              {zohoCrmSyncing ? "Syncing..." : "Start sync"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={dynamicsConnectOpen} onOpenChange={setDynamicsConnectOpen}>
        <DialogContent className="sm:max-w-md" {...({} as any)}>
          <DialogHeader className="space-y-2">
            <DialogTitle className="text-lg" {...({} as any)}>
              Connect Microsoft Dynamics 365
            </DialogTitle>
            <DialogDescription className="text-sm text-gray-500" {...({} as any)}>
              Enter your Dynamics 365 Dataverse Environment URL to start authorization.
            </DialogDescription>
          </DialogHeader>
          <div className="py-4">
            <Label htmlFor="dynamics-resource">Environment URL</Label>
            <Input
              id="dynamics-resource"
              placeholder="https://orgxxxxxx.crm.dynamics.com"
              value={dynamicsResourceUrl}
              onChange={(e) => setDynamicsResourceUrl(e.target.value)}
              className="mt-2"
            />
          </div>
          <DialogFooter className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDynamicsConnectOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={handleSubmitDynamicsConnect}
              disabled={connecting === "microsoft-dynamics-365"}
              className="bg-primary text-primary-foreground hover:bg-primary/90"
            >
              {connecting === "microsoft-dynamics-365" ? "Redirecting…" : "Connect"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={dynamicsSyncOpen} onOpenChange={setDynamicsSyncOpen}>
        <DialogContent className="sm:max-w-md" {...({} as any)}>
          <DialogHeader className="space-y-2">
            <DialogTitle className="text-lg" {...({} as any)}>
              Sync Dynamics 365 leads
            </DialogTitle>
            <DialogDescription className="text-sm text-gray-500" {...({} as any)}>
              Choose an event and how many CRM records to import. Processing runs
              in the background — you can start other CRM syncs while this runs.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="rounded-lg border border-amber-100 bg-amber-50/50 p-4 text-sm text-amber-900 space-y-2">
              {loadingDynamicsStats ? (
                <p className="text-gray-500 animate-pulse">Loading Dynamics 365 contacts statistics...</p>
              ) : dynamicsStats ? (
                <>
                  <p className="font-normal text-amber-800">
                    <span className="font-semibold text-amber-900">
                      {dynamicsStats.has_email_contacts} contacts
                    </span>{" "}
                    with email can be imported (of {dynamicsStats.total_contacts} total in Dynamics 365).
                  </p>
                  <p className="text-xs font-normal text-amber-800">
                    You will import up to{" "}
                    <span className="font-bold text-amber-950">
                      {(() => {
                        const emailContacts = dynamicsStats.has_email_contacts;
                        if (dynamicsLimitType === "all") return emailContacts;
                        if (dynamicsLimitType === "100") return Math.min(100, emailContacts);
                        if (dynamicsLimitType === "200") return Math.min(200, emailContacts);
                        if (dynamicsLimitType === "custom") {
                          const parsed = parseInt(dynamicsCustomLimit, 10);
                          return !isNaN(parsed) && parsed > 0 ? Math.min(parsed, emailContacts) : 0;
                        }
                        return 0;
                      })()}
                    </span>{" "}
                    records.
                  </p>
                  <p className="text-xs text-amber-700 font-normal">
                    Dynamics 365 contacts without an email address are skipped during import.
                  </p>
                </>
              ) : (
                <p className="text-gray-500">Could not retrieve contact stats from Dynamics 365.</p>
              )}
            </div>

            <div>
              <Label htmlFor="dynamics-event" className="text-sm font-semibold text-gray-700">
                Event (from this app)
              </Label>
              <select
                id="dynamics-event"
                className="mt-2 w-full rounded-md border border-gray-300 px-3 py-2 text-sm bg-white"
                value={dynamicsSyncEventId}
                onChange={(e) => setDynamicsSyncEventId(e.target.value)}
              >
                <option value="">Select an event</option>
                {Array.isArray(workspaceEvents) &&
                  workspaceEvents.map((ev: { id: string; name: string }) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.name}
                    </option>
                  ))}
              </select>
              {Array.isArray(workspaceEvents) && workspaceEvents.length === 0 && (
                <p className="mt-2 text-sm text-amber-600">
                  No events yet. Create an event in <strong>Events</strong> first,
                  then come back to sync.
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label className="text-sm font-semibold text-gray-700">
                How many records to sync?
              </Label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setDynamicsLimitType("all")}
                  className={`rounded-lg border px-3 py-2.5 text-sm font-medium transition-all ${dynamicsLimitType === "all"
                      ? "border-orange-500 bg-orange-50/30 text-orange-600 font-semibold ring-1 ring-orange-500"
                      : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                    }`}
                >
                  All available
                </button>
                <button
                  type="button"
                  onClick={() => setDynamicsLimitType("100")}
                  className={`rounded-lg border px-3 py-2.5 text-sm font-medium transition-all ${dynamicsLimitType === "100"
                      ? "border-orange-500 bg-orange-50/30 text-orange-600 font-semibold ring-1 ring-orange-500"
                      : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                    }`}
                >
                  First 100
                </button>
                <button
                  type="button"
                  onClick={() => setDynamicsLimitType("200")}
                  className={`rounded-lg border px-3 py-2.5 text-sm font-medium transition-all ${dynamicsLimitType === "200"
                      ? "border-orange-500 bg-orange-50/30 text-orange-600 font-semibold ring-1 ring-orange-500"
                      : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                    }`}
                >
                  First 200
                </button>
                <button
                  type="button"
                  onClick={() => setDynamicsLimitType("custom")}
                  className={`rounded-lg border px-3 py-2.5 text-sm font-medium transition-all ${dynamicsLimitType === "custom"
                      ? "border-orange-500 bg-orange-50/30 text-orange-600 font-semibold ring-1 ring-orange-500"
                      : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                    }`}
                >
                  Custom amount
                </button>
              </div>
              {dynamicsLimitType === "custom" && (
                <div className="mt-2 transition-all">
                  <Input
                    type="number"
                    value={dynamicsCustomLimit}
                    onChange={(e) => setDynamicsCustomLimit(e.target.value)}
                    placeholder="e.g. 500"
                    className="w-full rounded-md border-gray-300 px-3 py-2 text-sm"
                  />
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 pt-2">
              <input
                type="checkbox"
                id="dynamics-auto-sync"
                checked={dynamicsUseForAutoSync}
                onChange={(e) => setDynamicsUseForAutoSync(e.target.checked)}
                className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary cursor-pointer"
              />
              <Label
                htmlFor="dynamics-auto-sync"
                className="text-sm font-normal cursor-pointer select-none"
              >
                Use this event for automatic sync (every 30 min)
              </Label>
            </div>
          </div>
          <DialogFooter className="flex justify-end gap-2">
            <Button
              variant="outline"
              onClick={() => setDynamicsSyncOpen(false)}
            >
              Cancel
            </Button>
            <Button
              onClick={handleDynamicsSync}
              disabled={!dynamicsSyncEventId || dynamicsSyncing || loadingDynamicsStats}
              className="bg-primary text-primary-foreground hover:bg-primary/90"
            >
              {dynamicsSyncing ? "Syncing..." : "Start sync"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConnectLinkedInModal
        open={linkedInConnectOpen}
        onOpenChange={setLinkedInConnectOpen}
        workspaceId={workspaceId}
        onSuccess={() => {
          void mutateIntegrations();
          void mutateLinkedInConnections();
        }}
      />

      {workspaceId && (
        <TeamsChannelSelector
          workspaceId={workspaceId}
          isOpen={teamsSelectorOpen}
          onOpenChange={setTeamsSelectorOpen}
          onSaved={() => mutateIntegrations()}
        />
      )}
    </SettingsLayout>
  );
}

IntegrationsPage.getLayout = function getLayout(page) {
  return page;
};
