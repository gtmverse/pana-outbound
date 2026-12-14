/** Main app hostname from NEXT_PUBLIC_APP_DOMAIN (no scheme, port or path). */
function appHostname(): string {
  const raw = (process.env.NEXT_PUBLIC_APP_DOMAIN || "").trim();
  if (!raw) return "";
  const withoutScheme = raw.replace(/^https?:\/\//i, "");
  return withoutScheme.split("/")[0].split(":")[0].replace(/\.$/, "").toLowerCase();
}

/** Default utm_source for in-product links (e.g. Calendly scheduling URLs). */
export function defaultProductUtmSource(): string {
  const host = appHostname();
  if (!host) return "pana";
  if (host.includes("pana.space")) return "pana";
  const label = host.split(".")[0];
  if (label && label !== "www" && label !== "localhost") return label;
  return "pana";
}
