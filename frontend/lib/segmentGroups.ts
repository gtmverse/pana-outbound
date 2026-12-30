// Groups segments into folders by the website whose run created them.

export const MANUAL_GROUP_KEY = "__manual__";

export type GroupableSegment = {
  id: string;
  name: string;
  status: string;
  updated_at: string;
  source_website?: string | null;
};

export type SegmentGroup<T extends GroupableSegment> = {
  /** Hostname, or MANUAL_GROUP_KEY for segments made by hand. */
  key: string;
  label: string;
  segments: T[];
  /** Latest update of any segment in the folder (ms). */
  lastActive: number;
};

/** "https://www.Acme.io/pricing" -> "acme.io". Falls back to the trimmed text. */
export function websiteHost(url?: string | null): string {
  const raw = (url || "").trim();
  if (!raw) return "";
  try {
    const host = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`).hostname;
    return host.toLowerCase().replace(/^www\./, "");
  } catch {
    return raw.toLowerCase().replace(/^www\./, "");
  }
}

const time = (s: string) => new Date(s).getTime() || 0;

/** Folders newest first; segments inside newest first; hand-made segments last. */
export function groupSegmentsByWebsite<T extends GroupableSegment>(segments: T[]): SegmentGroup<T>[] {
  const groups = new Map<string, SegmentGroup<T>>();
  for (const s of segments) {
    const host = websiteHost(s.source_website);
    const key = host || MANUAL_GROUP_KEY;
    let g = groups.get(key);
    if (!g) {
      g = { key, label: host || "Own segments", segments: [], lastActive: 0 };
      groups.set(key, g);
    }
    g.segments.push(s);
    g.lastActive = Math.max(g.lastActive, time(s.updated_at));
  }
  const list = [...groups.values()];
  for (const g of list) g.segments.sort((a, b) => time(b.updated_at) - time(a.updated_at));
  return list.sort((a, b) => {
    if (a.key === MANUAL_GROUP_KEY) return 1;
    if (b.key === MANUAL_GROUP_KEY) return -1;
    return b.lastActive - a.lastActive;
  });
}
