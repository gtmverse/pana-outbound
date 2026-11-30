import useSWR from "swr";
import apiClient from "@/lib/apiClient";

type SeatUsage = {
  used?: number | null;
  /** null = unlimited */
  limit?: number | null;
  pending_invites?: number | null;
};

/**
 * Seat usage from GET /v1/workspaces/{id}/billing/ (shares the
 * "workspace-billing" SWR cache with the plans and billing pages).
 *
 * `multiSeat` is true for plans with more than one user (Olai Team and
 * Enterprise), which are the plans that can add team members.
 */
export function useWorkspaceSeats(workspaceId?: string | null) {
  const swr = useSWR(
    workspaceId ? ["workspace-billing", workspaceId] : null,
    () => apiClient.getWorkspaceBilling(workspaceId as string),
  );
  const seats: SeatUsage | undefined =
    swr.data?.usage?.seats ??
    (swr.data?.entitlements?.limits
      ? { used: null, limit: swr.data.entitlements.limits.seats ?? null }
      : undefined);
  const billingLoaded = Boolean(swr.data) && !swr.isLoading;
  const limit = seats?.limit;
  const used = Number(seats?.used ?? 0);
  const multiSeat = billingLoaded && (limit == null || Number(limit) > 1);
  const seatsRemaining =
    !billingLoaded || limit == null ? null : Math.max(Number(limit) - used, 0);

  return {
    seats,
    billingLoaded,
    multiSeat,
    seatsRemaining,
    seatLimitReached: seatsRemaining !== null && seatsRemaining <= 0,
    mutate: swr.mutate,
  };
}
