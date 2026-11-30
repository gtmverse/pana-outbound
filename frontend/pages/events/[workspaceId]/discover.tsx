/**
 * Workspace-scoped Discover URL (matches sidebar `workspacePath(ws, "/discover")`).
 * Without this file, `/events/{workspaceId}/discover` was handled by `[id]/index.tsx`
 * and triggered GET `/v1/.../events/discover/` (404 — not a real event id).
 */
export { default } from "../discover";
