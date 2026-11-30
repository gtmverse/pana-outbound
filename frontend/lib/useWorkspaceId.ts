import { useRouter } from "next/router";

/** `workspaceId` segment from app URLs (`/events/[workspaceId]/…`). */
export function useWorkspaceId(): string | undefined {
  const router = useRouter();
  const raw = router.query.workspaceId;
  const id = Array.isArray(raw) ? raw[0] : raw;
  return typeof id === "string" ? id : undefined;
}
