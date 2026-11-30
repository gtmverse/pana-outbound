import { getAppHostname } from "@/lib/publicBaseDomain";

/** Default utm_source for share/landing links. */
export function defaultProductUtmSource(): string {
  const host = getAppHostname();
  if (!host) return "pana";
  if (host.includes("pana.space")) return "pana";
  if (host.includes("mathiverse")) return "mathiverse";
  const label = host.split(".")[0];
  if (label && label !== "www") return label;
  return "pana";
}
