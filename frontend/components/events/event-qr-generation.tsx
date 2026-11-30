// @ts-nocheck
import { useMemo } from "react";

import EventTrackableQrSection from "@/components/qr/EventTrackableQrSection";
import {
  appendLandingShareUtmParams,
  resolveEventShareUtm,
} from "@/lib/landingShareUrl";
import {
  getPublicShareUrl,
  normalizeShareUrlOrigin,
} from "@/lib/publicShareUrl";

import type { ScopedPermissions } from "@/lib/permissions";

interface EventQrGenerationProps {
  event: any;
  workspaceId: string;
  workspaceSlug?: string | null;
  subdomainEnabled?: boolean;
  permissions?: ScopedPermissions;
  leadsPermissions?: ScopedPermissions;
}

export default function EventQrGeneration({
  event,
  workspaceId,
  workspaceSlug,
  subdomainEnabled,
  permissions,
  leadsPermissions,
}: EventQrGenerationProps) {
  const landingEnabled =
    event?.landing_enabled === true || event?.landing_page?.enabled === true;

  const canonicalEventUrl = useMemo(() => {
    if (!event?.id) return "";
    return getPublicShareUrl({
      workspaceSlug,
      subdomainEnabled,
      type: "event",
      id: event.id,
    });
  }, [event?.id, workspaceSlug, subdomainEnabled]);

  const landingUrl = useMemo(() => {
    if (!event?.id || !canonicalEventUrl) return "";
    const rawBase = event.landing_page_url || canonicalEventUrl;
    const base = normalizeShareUrlOrigin(rawBase, canonicalEventUrl);
    return appendLandingShareUtmParams(base, {
      eventId: event.id,
      eventName: event.name,
      workspaceSlug,
      shareUtm: resolveEventShareUtm(event),
    });
  }, [event, canonicalEventUrl, workspaceSlug]);

  if (!workspaceId || !event?.id) return null;

  return (
    <div className="mx-auto max-w-5xl pb-8">
      <EventTrackableQrSection
        workspaceId={workspaceId}
        eventId={event.id}
        eventName={event.name}
        eventPublicUrl={landingUrl}
        landingShareUrl={landingUrl}
        landingEnabled={landingEnabled && Boolean(landingUrl)}
        workspaceSlug={workspaceSlug}
        subdomainEnabled={subdomainEnabled}
        permissions={permissions}
        leadsPermissions={leadsPermissions}
      />
    </div>
  );
}
