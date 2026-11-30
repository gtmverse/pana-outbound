import type { ReactNode } from "react";
import { qrTypeLabel, type IndividualQrFields, type IndividualQrType } from "@/lib/individualQr";

function Screen({ children }: { children: ReactNode }) {
  return <div className="flex h-full flex-col overflow-hidden bg-white text-gray-900">{children}</div>;
}

export function IndividualQrPhonePreview({
  type,
  title,
  fields,
}: {
  type: IndividualQrType | null;
  title: string;
  fields: IndividualQrFields;
}) {
  const name = title.trim() || (type ? qrTypeLabel(type) : "Example");

  return (
    <div className="flex h-full flex-col items-center justify-center bg-gray-100 px-6 py-8">
      <p className="mb-4 text-sm font-medium text-gray-500">Example</p>
      <div className="w-[280px] overflow-hidden rounded-[2rem] border-[10px] border-gray-900 bg-white shadow-sm">
        <div className="mx-auto mt-2 h-4 w-24 rounded-full bg-gray-900" />
        <div className="h-[460px] overflow-hidden rounded-b-[1.35rem]">
          {!type ? (
            <div className="grid h-full place-items-center text-xs text-gray-400">Choose a type</div>
          ) : type === "website" || type === "url" || type === "pdf-link" ? (
            <Screen>
              <div className="border-b px-3 py-2 text-[10px] text-gray-500">{fields.websiteUrl || fields.url || "https://"}</div>
              <div className="m-3 h-24 rounded bg-gray-200" />
              <div className="mx-3 h-2 rounded bg-gray-200" />
              <div className="mx-3 mt-2 h-2 w-2/3 rounded bg-gray-200" />
              <div className="mx-3 mt-4 h-10 rounded bg-gray-300" />
            </Screen>
          ) : type === "vcard" || type === "vcard-plus" ? (
            <Screen>
              <div className="bg-rose-700 px-4 py-6 text-center text-white">
                <p className="text-[10px] uppercase tracking-wide">{fields.company || "Contact"}</p>
                <p className="mt-1 text-lg font-semibold">{fields.fullName || name}</p>
              </div>
              <div className="space-y-2 p-4 text-xs">
                <p>{fields.vcardPhone || "Phone"}</p>
                <p>{fields.vcardEmail || "Email"}</p>
                <p>{fields.vcardWebsite || "Website"}</p>
                <p>{fields.jobTitle || "Title"}</p>
              </div>
            </Screen>
          ) : type === "images" ? (
            <Screen>
              <div className="grid flex-1 grid-cols-2 gap-2 p-3">
                {(fields.images.length ? fields.images : [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }]).slice(0, 4).map((image) => (
                  <div key={image.id} className="rounded bg-gray-200" />
                ))}
              </div>
            </Screen>
          ) : type === "video" ? (
            <Screen>
              <div className="m-3 grid h-36 place-items-center rounded bg-gray-800 text-xs text-white">Video</div>
              <p className="px-3 text-xs text-gray-500">{fields.videoUrl || "Video link"}</p>
            </Screen>
          ) : type === "multi-url" || type === "socials" ? (
            <Screen>
              <p className="px-4 pt-4 text-sm font-semibold">{name}</p>
              <ul className="mt-3 divide-y">
                {(type === "socials" ? fields.socials.map((row) => row.url || row.network) : fields.links.map((row) => row.label || row.url))
                  .slice(0, 5)
                  .map((label) => (
                    <li key={label} className="px-4 py-3 text-xs">
                      {label || "Link"}
                    </li>
                  ))}
              </ul>
            </Screen>
          ) : type === "app" ? (
            <Screen>
              <div className="p-4">
                <p className="text-sm font-semibold">{name}</p>
                <div className="mt-4 rounded-lg bg-gray-900 px-3 py-2 text-center text-xs text-white">App Store</div>
                <div className="mt-2 rounded-lg border px-3 py-2 text-center text-xs">Google Play</div>
              </div>
            </Screen>
          ) : type === "wifi" ? (
            <Screen>
              <div className="p-4 text-sm">
                <p className="font-semibold">Wi-Fi</p>
                <p className="mt-3 text-xs text-gray-500">{fields.wifiSsid || "Network name"}</p>
              </div>
            </Screen>
          ) : (
            <Screen>
              <div className="p-4">
                <p className="text-sm font-semibold">{qrTypeLabel(type)}</p>
                <p className="mt-3 text-xs leading-5 text-gray-500">
                  {fields.text || fields.emailTo || fields.phone || fields.smsBody || "The scan opens this directly."}
                </p>
              </div>
            </Screen>
          )}
        </div>
      </div>
    </div>
  );
}
