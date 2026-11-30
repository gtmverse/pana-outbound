export type BackgroundPhoto = {
  id: string;
  alt: string;
  imageUrl: string;
  thumbUrl: string;
  photographerName: string;
  photographerUrl: string;
  unsplashUrl: string;
  tags: string;
};

function photo(id: string, alt: string, tags: string): BackgroundPhoto {
  const base = `https://images.unsplash.com/${id}`;
  return {
    id,
    alt,
    imageUrl: `${base}?auto=format&fit=crop&w=1920&h=1080&q=80`,
    thumbUrl: `${base}?auto=format&fit=crop&w=480&h=270&q=70`,
    photographerName: "Unsplash",
    photographerUrl: "https://unsplash.com/?utm_source=pana&utm_medium=referral",
    unsplashUrl: "https://unsplash.com/?utm_source=pana&utm_medium=referral",
    tags,
  };
}

/** Landscape starters used when the Unsplash API key is not configured. */
export const VIRTUAL_BACKGROUND_CATALOG: BackgroundPhoto[] = [
  photo("photo-1469854523086-cc02fe5d8800", "Open road at dusk", "road landscape travel"),
  photo("photo-1506905925346-21bda4d32df4", "Mountain ridge", "mountain nature"),
  photo("photo-1469474968028-56623f02e42e", "Sun over the valley", "nature sun valley"),
  photo("photo-1441974231531-c6227db76b6e", "Forest path", "forest nature trees"),
  photo("photo-1470071459604-3b5ec3a7fe05", "Fog over the hills", "fog hills nature"),
  photo("photo-1501785888041-af3ef285b470", "Lake and peaks", "lake mountain water"),
  photo("photo-1507525428034-b723cf961d3e", "Tropical beach", "beach ocean sea"),
  photo("photo-1475924156734-496f6cac6ec1", "Beach at sunset", "beach sunset"),
  photo("photo-1519681393784-d120267933ba", "Night sky over mountains", "night stars mountain"),
  photo("photo-1480714378408-67cf0d13bc1b", "City skyline", "city skyline urban"),
  photo("photo-1514565131-fce0801e5785", "City lights", "city night lights"),
  photo("photo-1497366216548-37526070297c", "Bright office", "office workspace desk"),
  photo("photo-1497366811353-6870744d04b2", "Modern workspace", "office interior"),
  photo("photo-1497215728101-856f4ea42174", "White office", "office minimal"),
  photo("photo-1524758631624-e2822e304c36", "Soft interior", "interior room home"),
  photo("photo-1447752875215-b2761acb3c5d", "Sunlit woods", "forest sun nature"),
  photo("photo-1426604966848-d7adac402bff", "Yosemite valley", "yosemite mountain nature"),
  photo("photo-1470770841072-f978cf4d019e", "Lake house", "lake cabin water"),
  photo("photo-1433086966358-54859d0ed716", "Waterfall", "waterfall nature water"),
  photo("photo-1470252649378-9c29740c9fa8", "Sunrise field", "sunrise field sky"),
  photo("photo-1500530855697-b586d89ba3ee", "Desert road", "desert road travel"),
  photo("photo-1418065460487-3e41a6c84dc5", "Misty forest", "forest mist nature"),
  photo("photo-1472214103451-9374bd1c798e", "Green hills", "hills green nature"),
  photo("photo-1557804506-669a67965ba0", "Abstract light", "abstract color light"),
];

export function filterBackgroundCatalog(query: string): BackgroundPhoto[] {
  const q = query.trim().toLowerCase();
  if (!q) return VIRTUAL_BACKGROUND_CATALOG;
  return VIRTUAL_BACKGROUND_CATALOG.filter((item) =>
    `${item.alt} ${item.tags}`.toLowerCase().includes(q),
  );
}
