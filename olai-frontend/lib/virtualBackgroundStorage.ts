export type StoredVirtualBackground = {
  id: string;
  title: string;
  cardId: string;
  imageUrl: string;
  thumbUrl: string;
  source: "unsplash" | "upload";
  unsplashPhotoId?: string;
  photographerName?: string;
  photographerUrl?: string;
  alt?: string;
  createdAt?: string;
  updatedAt: string;
  showQr?: boolean;
  qrPosition?: "top-left" | "top-right" | "bottom-left" | "bottom-right";
  qrScale?: number;
  qrCaption?: string;
  qrDesign?: {
    dotStyle?: string;
    dotColor?: string;
    cornerSquareStyle?: string;
    cornerDotStyle?: string;
    cornerColor?: string;
    backgroundColor?: string;
    backgroundTransparent?: boolean;
    correctionLevel?: string;
    logoPreset?: string;
    logoDataUrl?: string | null;
  };
};

const PREFIX = "pana-virtual-backgrounds:";

function storageKey(workspaceId: string) {
  return `${PREFIX}${workspaceId}`;
}

export function loadVirtualBackgrounds(
  workspaceId: string,
): StoredVirtualBackground[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(storageKey(workspaceId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item) => item && typeof item.id === "string" && typeof item.imageUrl === "string",
    );
  } catch {
    return [];
  }
}

export function saveVirtualBackground(
  workspaceId: string,
  item: StoredVirtualBackground,
): StoredVirtualBackground[] {
  const current = loadVirtualBackgrounds(workspaceId);
  const next = [
    item,
    ...current.filter((row) => row.id !== item.id),
  ];
  localStorage.setItem(storageKey(workspaceId), JSON.stringify(next));
  return next;
}

export function deleteVirtualBackground(workspaceId: string, id: string) {
  const next = loadVirtualBackgrounds(workspaceId).filter((row) => row.id !== id);
  localStorage.setItem(storageKey(workspaceId), JSON.stringify(next));
  return next;
}
