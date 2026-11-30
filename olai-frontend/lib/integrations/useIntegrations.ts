import { useCallback, useMemo } from "react";
import useSWR from "swr";
import {
  catalogToDisplayItems,
  isPerUserProvider,
  type DisplayIntegration,
} from "./catalog-ui";
import {
  findConnection,
  integrationsClient,
  isProviderConnected,
} from "./client";
import type { IntegrationConnection, IntegrationProvider } from "./types";
import apiClient from "../apiClient";

type UseIntegrationsOptions = {
  userId?: string | null;
  loadExtendedStatus?: boolean;
};

async function fetchConnectionMetadata(connectionId: string) {
  const detail = await integrationsClient.getConnection(connectionId);
  return detail.metadata ?? {};
}

export function useIntegrations(
  workspaceId: string | undefined,
  options: UseIntegrationsOptions = {},
) {
  const userId = options.userId ?? null;
  const loadExtendedStatus = options.loadExtendedStatus !== false;

  const { data: catalog, mutate: mutateCatalog, isLoading: catalogLoading } =
    useSWR(
      workspaceId ? ["integration-catalog", workspaceId] : null,
      () => integrationsClient.getCatalog(workspaceId!),
    );

  const {
    data: connectionsData,
    mutate: mutateConnections,
    isLoading: connectionsLoading,
  } = useSWR(
    workspaceId ? ["integration-connections", workspaceId] : null,
    () => integrationsClient.listConnections(workspaceId!, 1, 100),
  );

  const connections = connectionsData?.results ?? [];
  const providers = catalog?.providers ?? [];

  const displayProviders = useMemo(() => {
    const items = catalogToDisplayItems(providers);
    items.push({
      id: "whatsapp",
      name: "WhatsApp",
      provider: "WhatsApp",
      description: "Send automated WhatsApp messages for event registrations, invitations, reminders, and thank yous.",
      icon: "💬",
      logoUrl: "/images/WhatsApp.svg",
      category: "communication",
      authType: "none",
    });
    return items;
  }, [providers]);

  const isConnected = useCallback(
    (providerKey: string) => {
      const perUser = isPerUserProvider(providerKey);
      if (perUser && !userId) return false;
      return isProviderConnected(connections, providerKey, {
        userId: perUser ? userId : undefined,
      });
    },
    [connections, userId],
  );

  const getConnection = useCallback(
    (providerKey: string): IntegrationConnection | undefined =>
      findConnection(connections, providerKey, {
        userId: isPerUserProvider(providerKey) ? userId : undefined,
      }),
    [connections, userId],
  );

  const isCalendlyConnected = isConnected("calendly");
  const isGoogleCalendarConnected = isConnected("google-calendar");
  const isMicrosoftCalendarConnected = isConnected("microsoft-calendar");
  const isHubSpotConnected = isConnected("hubspot");
  const isAttioConnected = isConnected("attio");
  const isPipedriveConnected = isConnected("pipedrive");
  const isSalesforceConnected = isConnected("salesforce");
  const isKnowlarityConnected = isConnected("knowlarity");
  const isSlackConnected = isConnected("slack");
  const isZohoCrmConnected = isConnected("zoho-crm");
  const isDynamicsConnected = isConnected("microsoft-dynamics-365");

  const isTeamsConnected = isConnected("teams");
  const isLinkedInConnected = isConnected("linkedin");

  const hubspotConnection = getConnection("hubspot");
  const attioConnection = getConnection("attio");
  const pipedriveConnection = getConnection("pipedrive");
  const salesforceConnection = getConnection("salesforce");
  const knowlarityConnection = getConnection("knowlarity");
  const slackConnection = getConnection("slack");
  const zohoCrmConnection = getConnection("zoho-crm");
  const dynamicsConnection = getConnection("microsoft-dynamics-365");
  const teamsConnection = getConnection("teams");

  const { data: knowlarityStatus, mutate: mutateKnowlarity } = useSWR(
    loadExtendedStatus && knowlarityConnection?.id
      ? ["connection-detail", knowlarityConnection.id]
      : null,
    () => fetchConnectionMetadata(knowlarityConnection!.id),
  );

  const { data: hubspotStatus, mutate: mutateHubspot } = useSWR(
    loadExtendedStatus && hubspotConnection?.id
      ? ["connection-detail", hubspotConnection.id]
      : null,
    () => fetchConnectionMetadata(hubspotConnection!.id),
  );

  const { data: attioStatus, mutate: mutateAttio } = useSWR(
    loadExtendedStatus && attioConnection?.id
      ? ["connection-detail", attioConnection.id]
      : null,
    () => fetchConnectionMetadata(attioConnection!.id),
  );

  const { data: pipedriveStatus, mutate: mutatePipedrive } = useSWR(
    loadExtendedStatus && pipedriveConnection?.id
      ? ["connection-detail", pipedriveConnection.id]
      : null,
    () => fetchConnectionMetadata(pipedriveConnection!.id),
  );

  const { data: salesforceStatus, mutate: mutateSalesforce } = useSWR(
    loadExtendedStatus && salesforceConnection?.id
      ? ["connection-detail", salesforceConnection.id]
      : null,
    () => fetchConnectionMetadata(salesforceConnection!.id),
  );

  const { data: slackStatus, mutate: mutateSlack } = useSWR(
    loadExtendedStatus && slackConnection?.id
      ? ["connection-detail", slackConnection.id]
      : null,
    () => fetchConnectionMetadata(slackConnection!.id),
  );

  const { data: zohoCrmStatus, mutate: mutateZohoCrm } = useSWR(
    loadExtendedStatus && zohoCrmConnection?.id
      ? ["connection-detail", zohoCrmConnection.id]
      : null,
    () => fetchConnectionMetadata(zohoCrmConnection!.id),
  );

  const { data: dynamicsStatus, mutate: mutateDynamics } = useSWR(
    loadExtendedStatus && dynamicsConnection?.id
      ? ["connection-detail", dynamicsConnection.id]
      : null,
    () => fetchConnectionMetadata(dynamicsConnection!.id),
  );

  const { data: teamsStatus, mutate: mutateTeams } = useSWR(
    loadExtendedStatus && teamsConnection?.id
      ? ["connection-detail", teamsConnection.id]
      : null,
    () => fetchConnectionMetadata(teamsConnection!.id),
  );

  const { data: whatsappStatus, mutate: mutateWhatsapp } = useSWR(
    loadExtendedStatus && workspaceId
      ? ["whatsapp-status", workspaceId]
      : null,
    () => apiClient.get(`/v1/integrations/whatsapp/status/`, { headers: { 'X-Workspace-ID': workspaceId } })
  );

  const mutate = useCallback(() => {
    mutateCatalog();
    mutateConnections();
    mutateKnowlarity();
    mutateHubspot();
    mutateAttio();
    mutatePipedrive();
    mutateSalesforce();
    mutateSlack();
    mutateZohoCrm();
    mutateDynamics();
    mutateTeams();
  }, [
    mutateCatalog,
    mutateConnections,
    mutateKnowlarity,
    mutateHubspot,
    mutateAttio,
    mutatePipedrive,
    mutateSalesforce,
    mutateSlack,
    mutateZohoCrm,
    mutateDynamics,
    mutateTeams,
  ]);

  return {
    catalog,
    providers: providers as IntegrationProvider[],
    displayProviders: displayProviders as DisplayIntegration[],
    connections,
    isLoading: Boolean(workspaceId) && (catalogLoading || connectionsLoading),
    isConnected,
    getConnection,
    mutate,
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
    calendlyConnection: getConnection("calendly"),
    googleCalendarConnection: getConnection("google-calendar"),
    microsoftCalendarConnection: getConnection("microsoft-calendar"),
    linkedinConnection: getConnection("linkedin"),
    hubspotConnection,
    attioConnection,
    pipedriveConnection,
    salesforceConnection,
    knowlarityConnection,
    slackConnection,
    zohoCrmConnection,
    dynamicsConnection,
    teamsConnection,
    knowlarityStatus,
    hubspotStatus,
    attioStatus,
    pipedriveStatus,
    salesforceStatus,
    slackStatus,
    zohoCrmStatus,
    dynamicsStatus,
    teamsStatus,
    whatsappStatus,
  };
}
