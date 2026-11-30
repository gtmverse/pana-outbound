export interface StoredSignatureDesign {
  id: string;
  layoutId: string;
  paletteId: string;
  paletteColors?: {
    primary: string;
    secondary: string;
    text: string;
    muted: string;
    accent: string;
    border: string;
    surface: string;
  } | null;
  bannerId: string | null;
  bannerBackground?: string;
  bannerAccent?: string;
  signatureName: string;
  inlineBannerHeadline?: string;
  inlineBannerSubline?: string;
  inlineBannerDetail?: string;
  inlineBannerCta?: string;
  inlineBannerLink?: string;
  fullName?: string;
  designation?: string;
  phone?: string;
  email?: string;
  website?: string;
  tagline?: string;
  tagline2?: string;
  companyName?: string;
  address?: string;
  photoUrl?: string;
  logoUrl?: string;
  instagram?: string;
  x?: string;
  facebook?: string;
  linkedin?: string;
  qrUrl?: string;
  updatedAt?: string;
}

const LIST_PREFIX = "pana-signature-designs:";
const LEGACY_PREFIX = "pana-signature-design:";

export function createSignatureId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `sig-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function listKey(workspaceId: string, userId?: string) {
  return `${LIST_PREFIX}${workspaceId}:${userId || "default"}`;
}

function legacyKey(workspaceId: string, userId?: string) {
  return `${LEGACY_PREFIX}${workspaceId}:${userId || "default"}`;
}

function readList(workspaceId: string, userId?: string): StoredSignatureDesign[] | null {
  const raw = localStorage.getItem(listKey(workspaceId, userId));
  if (!raw) return null;
  const parsed = JSON.parse(raw) as unknown;
  if (!Array.isArray(parsed)) return [];
  return parsed.filter(
    (item): item is StoredSignatureDesign =>
      Boolean(item) && typeof item === "object" && typeof (item as StoredSignatureDesign).id === "string",
  );
}

function migrateLegacy(workspaceId: string, userId?: string): StoredSignatureDesign[] {
  const raw = localStorage.getItem(legacyKey(workspaceId, userId));
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as StoredSignatureDesign;
    if (!parsed || typeof parsed !== "object" || !parsed.layoutId) return [];
    const migrated: StoredSignatureDesign = {
      ...parsed,
      id: parsed.id || createSignatureId(),
      signatureName: parsed.signatureName || "My signature",
      updatedAt: parsed.updatedAt || new Date().toISOString(),
    };
    localStorage.setItem(listKey(workspaceId, userId), JSON.stringify([migrated]));
    localStorage.removeItem(legacyKey(workspaceId, userId));
    return [migrated];
  } catch {
    return [];
  }
}

export function loadSignatureDesigns(
  workspaceId: string,
  userId?: string,
): StoredSignatureDesign[] {
  if (typeof window === "undefined") return [];
  try {
    const listed = readList(workspaceId, userId);
    if (listed) return listed;
    return migrateLegacy(workspaceId, userId);
  } catch {
    return [];
  }
}

export function loadSignatureDesign(
  workspaceId: string,
  userId?: string,
  id?: string,
): StoredSignatureDesign | null {
  const all = loadSignatureDesigns(workspaceId, userId);
  if (id) return all.find((item) => item.id === id) ?? null;
  return all[0] ?? null;
}

export function saveSignatureDesign(
  workspaceId: string,
  design: StoredSignatureDesign,
  userId?: string,
) {
  if (typeof window === "undefined") return design;
  const id = design.id || createSignatureId();
  const next: StoredSignatureDesign = {
    ...design,
    id,
    signatureName: design.signatureName || "My signature",
    updatedAt: new Date().toISOString(),
  };
  const rest = loadSignatureDesigns(workspaceId, userId).filter((item) => item.id !== id);
  localStorage.setItem(listKey(workspaceId, userId), JSON.stringify([next, ...rest]));
  return next;
}

export function deleteSignatureDesign(
  workspaceId: string,
  id: string,
  userId?: string,
) {
  if (typeof window === "undefined") return;
  const rest = loadSignatureDesigns(workspaceId, userId).filter((item) => item.id !== id);
  localStorage.setItem(listKey(workspaceId, userId), JSON.stringify(rest));
}
