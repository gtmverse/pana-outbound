import useSWR from "swr";
import { findConnection, integrationsClient, isProviderConnected } from "./client";
import { isPerUserProvider } from "./catalog-ui";

type Options = {
  userId?: string | null;
  enabled?: boolean;
};

/**
 * Lightweight hook for a single provider's connection state via the platform API.
 */
export function useProviderConnected(
  workspaceId: string | undefined,
  providerKey: string,
  options: Options = {},
) {
  const enabled = options.enabled !== false && Boolean(workspaceId);
  const perUser = isPerUserProvider(providerKey);
  const userId = perUser ? options.userId : undefined;

  const { data, mutate, isLoading } = useSWR(
    enabled ? ["integration-connections", workspaceId, providerKey] : null,
    () => integrationsClient.listConnections(workspaceId!, 1, 100),
  );

  const connections = data?.results ?? [];
  const scopedUserId = perUser ? userId : undefined;
  const connection = findConnection(connections, providerKey, {
    userId: scopedUserId,
  });
  const connected =
    perUser && !scopedUserId
      ? false
      : isProviderConnected(connections, providerKey, { userId: scopedUserId });

  return {
    connected,
    connection,
    isLoading: enabled && isLoading && data === undefined,
    mutate,
  };
}
