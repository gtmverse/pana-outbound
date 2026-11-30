// @ts-nocheck

import EventSocialCardsSection from "@/components/social-cards/EventSocialCardsSection";

import type { ScopedPermissions } from "@/lib/permissions";

type EventSocialCardsProps = {
  event: any;
  workspaceId: string;
  permissions?: ScopedPermissions;
};

export default function EventSocialCards({
  event,
  workspaceId,
  permissions,
}: EventSocialCardsProps) {
  if (!workspaceId || !event?.id) return null;

  return (
    <EventSocialCardsSection
      workspaceId={workspaceId}
      eventId={event.id}
      event={event}
      permissions={permissions}
    />
  );
}
