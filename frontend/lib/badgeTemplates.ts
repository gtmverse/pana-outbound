/** "My badges": reusable badge designs saved for the workspace. */
import apiClient from "@/lib/apiClient";
import type { BadgeDesign } from "@/components/badge/badge-design";

export type BadgeTemplate = {
  id: string;
  name: string;
  design: BadgeDesign;
  created_at: string;
  updated_at: string;
};

const base = (workspaceId: string) => `/v1/${workspaceId}/events/badge-templates/`;

export function listBadgeTemplates(workspaceId: string): Promise<BadgeTemplate[]> {
  return apiClient.get(base(workspaceId));
}

export function createBadgeTemplate(workspaceId: string, name: string, design: BadgeDesign): Promise<BadgeTemplate> {
  return apiClient.post(base(workspaceId), { name, design });
}

export function renameBadgeTemplate(workspaceId: string, id: string, name: string): Promise<BadgeTemplate> {
  return apiClient.patch(`${base(workspaceId)}${id}/`, { name });
}

export function deleteBadgeTemplate(workspaceId: string, id: string): Promise<void> {
  return apiClient.delete(`${base(workspaceId)}${id}/`);
}

/** Compare designs the way the server stores them (it adds `version` and drops empty parts). */
export function normaliseDesign(design: BadgeDesign | null | undefined): string {
  const strip = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(strip);
    if (v && typeof v === "object") {
      const out: Record<string, unknown> = {};
      for (const key of Object.keys(v as Record<string, unknown>).sort()) {
        if (key === "version") continue;
        const val = strip((v as Record<string, unknown>)[key]);
        if (val === "" || val == null) continue;
        if (typeof val === "object" && !Array.isArray(val) && !Object.keys(val as object).length) continue;
        out[key] = val;
      }
      return out;
    }
    return v;
  };
  return JSON.stringify(strip(design || {}));
}

export function sameDesign(a: BadgeDesign | null | undefined, b: BadgeDesign | null | undefined): boolean {
  return normaliseDesign(a) === normaliseDesign(b);
}

/** Design without the server's bookkeeping, ready for the editor. */
export function editableDesign(design: BadgeDesign | null | undefined): BadgeDesign {
  return JSON.parse(normaliseDesign(design)) as BadgeDesign;
}
