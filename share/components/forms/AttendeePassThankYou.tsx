import { EventBadge } from "@/components/badge/EventBadge";
import type { AttendeePassInfo } from "@/lib/attendeePass";

type AttendeePassThankYouProps = {
  pass: AttendeePassInfo;
};

export function AttendeePassThankYou({ pass }: AttendeePassThankYouProps) {
  return (
    <div className="mt-8 flex flex-col items-center gap-4">
      <EventBadge pass={pass} size="md" backdrop="#ffffff" />
      <a
        href={pass.badge_url}
        target="_blank"
        rel="noopener noreferrer"
        className="text-sm font-medium text-indigo-600 hover:underline"
      >
        Open badge in new tab
      </a>
      <p className="max-w-xs text-center text-xs text-gray-500">
        Show this badge at check-in. We also emailed it to you if you gave an email address.
      </p>
    </div>
  );
}
