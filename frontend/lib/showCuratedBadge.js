/** Curated badge is only for a published directory listing. */
export function showCuratedBadge(row) {
  return row?.source === "directory" && row?.status === "published";
}
