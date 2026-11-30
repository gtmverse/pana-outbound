import { QRCodeCanvas } from "qrcode.react";
import type { AttendeePassInfo } from "@/lib/attendeePass";

type AttendeePassThankYouProps = {
  pass: AttendeePassInfo;
};

export function AttendeePassThankYou({ pass }: AttendeePassThankYouProps) {
  const eventName = pass.event?.name?.trim();
  return (
    <div className="mt-8 rounded-2xl border border-gray-200 bg-white px-5 py-6 shadow-sm">
      <p className="text-sm font-semibold uppercase tracking-wide text-gray-500">
        Your check-in pass
      </p>
      <p className="mt-1 text-lg font-semibold text-gray-900">
        {pass.attendee_name || "You're registered"}
      </p>
      {eventName ? (
        <p className="mt-1 text-sm text-gray-600">{eventName}</p>
      ) : null}
      <div className="mt-5 flex flex-col items-center gap-4">
        <div className="rounded-xl border border-gray-200 bg-white p-3">
          <QRCodeCanvas value={pass.badge_url} size={180} level="M" />
        </div>
        <a
          href={pass.badge_url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-sm font-medium text-primary hover:underline"
        >
          Open pass in new tab
        </a>
        <p className="max-w-xs text-center text-xs text-gray-500">
          Show this QR code at check-in. We also emailed your pass if you
          provided an email address.
        </p>
      </div>
    </div>
  );
}
