export interface EventTag {
  tag_id: string;
  title: string;
  color: string;
}

export function normalizeEventTags(raw: unknown): EventTag[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((tag) => {
      if (typeof tag === "string") {
        return { tag_id: tag, title: tag, color: "#6b7280" };
      }
      if (tag && typeof tag === "object") {
        const t = tag as Record<string, unknown>;
        const tagId = String(t.tag_id ?? t.id ?? "");
        if (!tagId) return null;
        return {
          tag_id: tagId,
          title: String(t.title ?? t.name ?? tagId),
          color: String(t.color ?? "#6b7280"),
        };
      }
      return null;
    })
    .filter(Boolean) as EventTag[];
}

export function eventTagsPayload(tags: unknown): EventTag[] {
  return normalizeEventTags(tags).map((tag) => ({
    tag_id: tag.tag_id,
    title: tag.title,
    color: tag.color,
  }));
}
