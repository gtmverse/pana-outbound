import useSWR from "swr";
import type { ComponentProps } from "react";
import { UserAvatar } from "@/components/ui/user-avatar";
import apiClient from "@/lib/apiClient";
import {
  buildMembersByEmail,
  resolveOrganizerProfile,
} from "@/lib/organizerUtils";
import { cn } from "@/lib/utils";

type UserAvatarSize = ComponentProps<typeof UserAvatar>["size"];

interface EventOrganizerAvatarsProps {
  organizers?: unknown[] | null;
  workspaceId?: string | null;
  maxVisible?: number;
  /** When true, list every organizer (no truncation). */
  showAll?: boolean;
  size?: UserAvatarSize;
  className?: string;
  showLabel?: boolean;
  emptyLabel?: string;
  layout?: "stack" | "list";
}

export default function EventOrganizerAvatars({
  organizers,
  workspaceId,
  maxVisible = 3,
  showAll = false,
  size = "sm",
  className,
  showLabel = true,
  emptyLabel = "No organizers",
  layout = "stack",
}: EventOrganizerAvatarsProps) {
  const { data: membersRaw } = useSWR(
    workspaceId ? `workspace-members-event-organizers-${workspaceId}` : null,
    () => apiClient.getWorkspaceMembers(workspaceId!),
  );

  const members = Array.isArray(membersRaw)
    ? membersRaw
    : membersRaw?.results || membersRaw?.data || [];

  const membersByEmail = buildMembersByEmail(members);
  const entries = Array.isArray(organizers) ? organizers : [];
  const count = entries.length;
  const visibleCount = showAll ? count : maxVisible;

  if (count === 0) {
    return (
      <span className={cn("text-sm text-gray-500", className)}>
        {emptyLabel}
      </span>
    );
  }

  const profiles = entries.slice(0, visibleCount).map((entry, index) => ({
    key: index,
    ...resolveOrganizerProfile(entry, membersByEmail),
  }));

  if (layout === "list") {
    return (
      <div className={cn(showAll ? "space-y-3" : "space-y-2.5", className)}>
        {profiles.map((profile) => (
          <div
            key={profile.avatarEmail || `${profile.title}-${profile.key}`}
            className="flex items-center gap-2.5"
          >
            <UserAvatar
              name={profile.avatarName || profile.displayName || undefined}
              email={profile.avatarEmail || undefined}
              toneSeed={
                profile.avatarEmail || profile.avatarName || profile.title
              }
              src={profile.avatarSrc || undefined}
              size={size}
              className="shrink-0"
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-gray-900">
                {profile.displayName || profile.title}
              </p>
              {profile.subtitle ? (
                <p className="truncate text-xs text-gray-500">
                  {profile.subtitle}
                </p>
              ) : null}
            </div>
          </div>
        ))}
        {count > visibleCount ? (
          <p className="text-xs text-gray-500">
            +{count - visibleCount} more organizer
            {count - visibleCount !== 1 ? "s" : ""}
          </p>
        ) : null}
      </div>
    );
  }

  const visible = profiles.map((profile) => (
    <UserAvatar
      key={`${profile.avatarEmail || profile.title}-${profile.key}`}
      name={profile.avatarName || profile.displayName || undefined}
      email={profile.avatarEmail || undefined}
      toneSeed={profile.avatarEmail || profile.avatarName || profile.title}
      src={profile.avatarSrc || undefined}
      size={size}
      className="-mr-1.5 border border-white"
    />
  ));

  return (
    <div className={cn("flex items-center gap-2", className)}>
      <div className="flex items-center pr-1">{visible}</div>
      {showLabel ? (
        <span className="min-w-0 truncate text-xs text-gray-500">
          {count === 1 && profiles[0]?.title ? (
            <span className="font-medium text-gray-700">{profiles[0].title}</span>
          ) : (
            `${count} organizer${count !== 1 ? "s" : ""}`
          )}
        </span>
      ) : null}
    </div>
  );
}
