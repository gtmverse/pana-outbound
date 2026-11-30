// @ts-nocheck
import { useCallback, useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import apiClient from "@/lib/apiClient";
import type { SavedReportView } from "@/components/reports/lib/module-report-types";

const MAX_VIEWS = 20;

function normalizeViews(raw: unknown): SavedReportView[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (v) =>
      v &&
      typeof v === "object" &&
      typeof v.id === "string" &&
      typeof v.title === "string" &&
      v.filters &&
      typeof v.filters === "object",
  );
}

export function useSavedReportViews(
  workspaceId: string | undefined,
  moduleKey: string,
) {
  const swrKey = workspaceId
    ? `report-views-${workspaceId}-${moduleKey}`
    : null;

  const { data, mutate, isLoading } = useSWR(swrKey, async () => {
    const res = await apiClient.getWorkspaceMemberUiPreferences(workspaceId);
    const reports = res?.ui_preferences?.reports?.[moduleKey];
    return {
      activeViewId: reports?.activeViewId || "default",
      views: normalizeViews(reports?.views),
    };
  });

  const views = data?.views ?? [];
  const activeViewId = data?.activeViewId ?? "default";

  const persist = useCallback(
    async (next: { activeViewId?: string; views?: SavedReportView[] }) => {
      if (!workspaceId) return;
      const currentViews = next.views ?? views;
      const currentActive = next.activeViewId ?? activeViewId;
      await apiClient.patchWorkspaceMemberUiPreferences(workspaceId, {
        reports: {
          [moduleKey]: {
            activeViewId: currentActive,
            views: currentViews,
          },
        },
      });
      await mutate(
        { activeViewId: currentActive, views: currentViews },
        { revalidate: false },
      );
    },
    [workspaceId, moduleKey, views, activeViewId, mutate],
  );

  const saveView = useCallback(
    async (title: string, filters: Record<string, string>) => {
      if (!title.trim()) return;
      if (views.length >= MAX_VIEWS) {
        throw new Error(`At most ${MAX_VIEWS} saved report views allowed`);
      }
      const id =
        typeof crypto !== "undefined" && crypto.randomUUID
          ? crypto.randomUUID()
          : `view-${Date.now()}`;
      const entry: SavedReportView = {
        id,
        title: title.trim(),
        filters: { ...filters },
        createdAt: new Date().toISOString(),
      };
      await persist({ views: [...views, entry], activeViewId: id });
      return entry;
    },
    [views, persist],
  );

  const deleteView = useCallback(
    async (viewId: string) => {
      const nextViews = views.filter((v) => v.id !== viewId);
      const nextActive =
        activeViewId === viewId ? "default" : activeViewId;
      await persist({ views: nextViews, activeViewId: nextActive });
    },
    [views, activeViewId, persist],
  );

  const setActiveView = useCallback(
    async (viewId: string) => {
      await persist({ activeViewId: viewId });
    },
    [persist],
  );

  return {
    views,
    activeViewId,
    isLoading,
    saveView,
    deleteView,
    setActiveView,
    persist,
  };
}

export function useSavedReportViewDialog() {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");

  useEffect(() => {
    if (!open) setTitle("");
  }, [open]);

  return { open, setOpen, title, setTitle };
}
