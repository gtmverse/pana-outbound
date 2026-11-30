/** Which detail-drawer sections have something to show. */
export function discoverDetailSections(row) {
  const payload = row?.payload || {};
  const venue = payload.venue && typeof payload.venue === "object" ? payload.venue : {};
  const venueName = String(row?.venue_name || venue.name || "").trim();
  const place = [row?.city || venue.city, venue.state, row?.country || venue.country]
    .map((part) => String(part || "").trim())
    .filter(Boolean)
    .join(", ");
  const venueLine = [venueName, place].filter(Boolean).join(" · ");
  const formatLabel = String(
    row?.format || payload.format || row?.event_type || payload.event_type || "",
  ).trim();
  const description = String(row?.event_description || payload.event_description || "").trim();
  const who = String(row?.who_should_attend || payload.who_should_attend || "").trim();
  const speakers = String(row?.speaker_detail || payload.speaker_detail || "").trim();
  const speakerCount = String(row?.speaker_count || payload.speaker_count || "").trim();
  const whoNot = String(row?.who_should_not_attend || payload.who_should_not_attend || "").trim();
  const notes = String(payload.notes || "").trim();
  const booths = Array.isArray(payload.booth_pricing) ? payload.booth_pricing.length : 0;
  const hasBody = Boolean(
    description || who || whoNot || speakers || speakerCount || notes || booths,
  );
  return { hasBody, venueLine, venueName, formatLabel, description };
}
