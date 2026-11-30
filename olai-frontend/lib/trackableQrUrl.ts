import { getWorkspacePublicOrigin } from "@/lib/publicShareUrl";

export function getTrackableQrShareUrl(opts: {
  slug: string;
  workspaceSlug?: string | null;
  subdomainEnabled?: boolean;
}): string {
  const origin = getWorkspacePublicOrigin(
    opts.workspaceSlug,
    opts.subdomainEnabled !== false,
  );
  return `${origin.replace(/\/$/, "")}/qr/${opts.slug}`;
}
