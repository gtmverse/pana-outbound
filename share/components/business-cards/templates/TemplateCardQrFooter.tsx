import { QRCodeCanvas } from "qrcode.react";

/**
 * QR shown in the card body (not on the banner). Renders nothing when `qrValue` is empty.
 */
export default function TemplateCardQrFooter({ qrValue }: { qrValue: string }) {
  const v = (qrValue || "").trim();
  if (!v) return null;

  return (
    <div className="mt-5 flex w-full justify-center">
      <div className="rounded-xl border border-gray-200 bg-white p-2 shadow-sm">
        <QRCodeCanvas value={v} size={56} level="M" fgColor="#000" />
      </div>
    </div>
  );
}
