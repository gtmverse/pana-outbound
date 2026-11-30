import { QRCodeCanvas } from "qrcode.react";
import { HiOutlineIdentification } from "react-icons/hi2";
import type { AttendeePassInfo } from "@/lib/attendeePass";
import { recordDetailCardClass } from "@/lib/record-detail-ui";
import { cn } from "@/lib/utils";

type LeadAttendeePassProps = {
  pass: AttendeePassInfo | null | undefined;
};

function formatDate(value?: string | null): string {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(undefined, {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

export default function LeadAttendeePass({ pass }: LeadAttendeePassProps) {
  if (!pass?.badge_url) {
    return (
      <div className={cn(recordDetailCardClass, "p-8 text-center")}>
        <HiOutlineIdentification className="mx-auto h-10 w-10 text-gray-300" />
        <p className="mt-3 text-sm font-medium text-gray-900">No event pass</p>
        <p className="mt-1 text-sm text-gray-500">
          Link this lead to an event registration to issue a check-in QR code.
        </p>
      </div>
    );
  }

  const eventName = pass.event?.name?.trim();
  const dateLabel = formatDate(pass.event?.start_date);

  return (
    <div className={cn(recordDetailCardClass, "mx-auto max-w-lg p-6")}>
      <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
        Event check-in pass
      </p>
      {eventName ? (
        <h2 className="mt-1 text-lg font-semibold text-gray-900">{eventName}</h2>
      ) : null}
      {dateLabel ? <p className="mt-1 text-sm text-gray-600">{dateLabel}</p> : null}

      <div className="mt-6 flex flex-col items-center gap-4">
        <div className="rounded-xl border border-gray-200 bg-white p-3">
          <QRCodeCanvas value={pass.badge_url} size={200} level="M" />
        </div>
        <p className="font-mono text-sm tracking-widest text-gray-700">
          {pass.badge_slug}
        </p>
        <a
          href={pass.badge_url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-sm font-medium text-primary hover:underline"
        >
          Open public pass page
        </a>
        {pass.checked_in ? (
          <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-emerald-700">
            Checked in
          </span>
        ) : (
          <p className="max-w-sm text-center text-xs text-gray-500">
            Attendees receive this QR after event registration. Staff can scan it
            from the event QR tab.
          </p>
        )}
      </div>
    </div>
  );
}
