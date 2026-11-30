import type { ReactNode } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  typeNeedsHost,
  type IndividualQrFields,
  type IndividualQrType,
  type SocialNetwork,
} from "@/lib/individualQr";

const NETWORKS: { id: SocialNetwork; label: string }[] = [
  { id: "linkedin", label: "LinkedIn" },
  { id: "instagram", label: "Instagram" },
  { id: "x", label: "X" },
  { id: "youtube", label: "YouTube" },
  { id: "tiktok", label: "TikTok" },
  { id: "facebook", label: "Facebook" },
  { id: "custom", label: "Custom" },
];

function Field({
  label,
  value,
  onChange,
  placeholder,
  type = "text",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: string;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs font-medium text-gray-500">{label}</Label>
      <Input
        type={type}
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

function Block({
  title,
  hint,
  children,
  open = false,
}: {
  title: string;
  hint: string;
  children: ReactNode;
  open?: boolean;
}) {
  return (
    <details open={open} className="rounded-lg border border-gray-200 bg-white">
      <summary className="cursor-pointer list-none px-4 py-3">
        <span className="block text-sm font-medium text-gray-900">{title}</span>
        <span className="mt-0.5 block text-xs text-gray-500">{hint}</span>
      </summary>
      <div className="space-y-3 border-t border-gray-100 px-4 py-4">{children}</div>
    </details>
  );
}

function DynamicOptions({
  fields,
  onFields,
  showWebsite,
}: {
  fields: IndividualQrFields;
  onFields: (patch: Partial<IndividualQrFields>) => void;
  showWebsite: boolean;
}) {
  return (
    <>
      <Block title="Time scheduling" hint="Limit the hours when this page is available.">
        <label className="flex items-center justify-between text-sm text-gray-700">
          Enable time ranges
          <input
            type="checkbox"
            checked={fields.scheduleEnabled}
            onChange={(event) => onFields({ scheduleEnabled: event.target.checked })}
          />
        </label>
        {fields.scheduleEnabled ? (
          <div className="grid grid-cols-2 gap-3">
            <Field label="From" type="time" value={fields.scheduleStart} onChange={(scheduleStart) => onFields({ scheduleStart })} />
            <Field label="Until" type="time" value={fields.scheduleEnd} onChange={(scheduleEnd) => onFields({ scheduleEnd })} />
          </div>
        ) : null}
      </Block>

      {showWebsite ? (
        <Block title="Basic information" hint="The address this code opens." open>
          <label className="flex items-center justify-between text-sm text-gray-700">
            Multi-country support
            <input
              type="checkbox"
              checked={fields.multiCountry}
              onChange={(event) => onFields({ multiCountry: event.target.checked })}
            />
          </label>
          <Field
            label="Website URL"
            value={fields.websiteUrl}
            placeholder="https://"
            onChange={(websiteUrl) => onFields({ websiteUrl })}
          />
          {fields.multiCountry
            ? fields.countries.map((row, index) => (
                <div key={row.id} className="grid grid-cols-[8rem_1fr] gap-2">
                  <Input
                    value={row.country}
                    placeholder="Country"
                    onChange={(event) => {
                      const countries = fields.countries.slice();
                      countries[index] = { ...row, country: event.target.value };
                      onFields({ countries });
                    }}
                  />
                  <Input
                    value={row.url}
                    placeholder="https://"
                    onChange={(event) => {
                      const countries = fields.countries.slice();
                      countries[index] = { ...row, url: event.target.value };
                      onFields({ countries });
                    }}
                  />
                </div>
              ))
            : null}
          {fields.multiCountry ? (
            <button
              type="button"
              className="text-xs font-medium text-blue-600"
              onClick={() =>
                onFields({
                  countries: [...fields.countries, { id: crypto.randomUUID(), country: "", url: "https://" }],
                })
              }
            >
              Add country
            </button>
          ) : null}
        </Block>
      ) : null}

      <Block title="Stats" hint="When the code starts, and how many scans it allows.">
        <Field label="Schedule a date" type="date" value={fields.startDate} onChange={(startDate) => onFields({ startDate })} />
        <Field
          label="Scan limit"
          type="number"
          value={fields.scanLimit}
          placeholder="Unlimited"
          onChange={(scanLimit) => onFields({ scanLimit })}
        />
      </Block>

      <Block title="Configuration" hint="Ask for a password before the page opens.">
        <Field
          label="Password"
          type="password"
          value={fields.pagePassword}
          placeholder="Optional"
          onChange={(pagePassword) => onFields({ pagePassword })}
        />
      </Block>
    </>
  );
}

function ContactFields({
  fields,
  onFields,
}: {
  fields: IndividualQrFields;
  onFields: (patch: Partial<IndividualQrFields>) => void;
}) {
  return (
    <div className="space-y-3">
      <Field label="Name" value={fields.fullName} onChange={(fullName) => onFields({ fullName })} />
      <Field label="Company" value={fields.company} onChange={(company) => onFields({ company })} />
      <Field label="Job title" value={fields.jobTitle} onChange={(jobTitle) => onFields({ jobTitle })} />
      <Field label="Phone" value={fields.vcardPhone} onChange={(vcardPhone) => onFields({ vcardPhone })} />
      <Field label="Email" value={fields.vcardEmail} onChange={(vcardEmail) => onFields({ vcardEmail })} />
      <Field label="Website" value={fields.vcardWebsite} onChange={(vcardWebsite) => onFields({ vcardWebsite })} />
      <Field label="Address" value={fields.vcardAddress} onChange={(vcardAddress) => onFields({ vcardAddress })} />
    </div>
  );
}

export function IndividualQrContentPanel({
  type,
  title,
  fields,
  onTitle,
  onFields,
  onUpload,
  uploading,
}: {
  type: IndividualQrType;
  title: string;
  fields: IndividualQrFields;
  onTitle: (title: string) => void;
  onFields: (patch: Partial<IndividualQrFields>) => void;
  onUpload: (file: File, target: "file" | "image" | "video") => void;
  uploading: boolean;
}) {
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-gray-900">Complete the content of the QR</h2>
        <Input
          value={title}
          onChange={(event) => onTitle(event.target.value)}
          placeholder="Name of your QR code..."
          className="mt-4"
          aria-label="Name of your QR code"
        />
      </div>

      {type === "text" ? <Field label="Text" value={fields.text} onChange={(text) => onFields({ text })} /> : null}
      {type === "url" || type === "pdf-link" ? (
        <Field
          label="URL"
          value={type === "pdf-link" ? fields.pdfLink : fields.url}
          placeholder="https://"
          onChange={(value) => onFields(type === "pdf-link" ? { pdfLink: value } : { url: value })}
        />
      ) : null}
      {type === "phone" ? <Field label="Phone number" value={fields.phone} onChange={(phone) => onFields({ phone })} /> : null}
      {type === "sms" ? (
        <div className="space-y-3">
          <Field label="Phone number" value={fields.smsNumber} onChange={(smsNumber) => onFields({ smsNumber })} />
          <Field label="Message" value={fields.smsBody} onChange={(smsBody) => onFields({ smsBody })} />
        </div>
      ) : null}
      {type === "email" ? (
        <div className="space-y-3">
          <Field label="To" value={fields.emailTo} onChange={(emailTo) => onFields({ emailTo })} />
          <Field label="Subject" value={fields.emailSubject} onChange={(emailSubject) => onFields({ emailSubject })} />
          <Field label="Message" value={fields.emailBody} onChange={(emailBody) => onFields({ emailBody })} />
        </div>
      ) : null}
      {type === "whatsapp" ? (
        <div className="space-y-3">
          <Field label="WhatsApp number" value={fields.whatsappNumber} onChange={(whatsappNumber) => onFields({ whatsappNumber })} />
          <Field label="Message" value={fields.whatsappBody} onChange={(whatsappBody) => onFields({ whatsappBody })} />
        </div>
      ) : null}
      {type === "wifi" ? (
        <div className="space-y-3">
          <Field label="Network name" value={fields.wifiSsid} onChange={(wifiSsid) => onFields({ wifiSsid })} />
          <Field label="Password" value={fields.wifiPassword} onChange={(wifiPassword) => onFields({ wifiPassword })} />
        </div>
      ) : null}
      {type === "vcard" || type === "vcard-plus" ? <ContactFields fields={fields} onFields={onFields} /> : null}
      {type === "file" ? (
        <label className="flex h-24 cursor-pointer items-center justify-center rounded-lg border border-dashed border-gray-300 bg-gray-50 text-sm text-gray-600">
          {uploading ? "Uploading…" : fields.fileName || "Upload a PDF"}
          <input
            type="file"
            accept="application/pdf,image/*,.csv,.xls,.xlsx"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) onUpload(file, "file");
              event.target.value = "";
            }}
          />
        </label>
      ) : null}
      {type === "images" ? (
        <div className="space-y-2">
          {fields.images.map((image) => (
            <p key={image.id} className="truncate text-sm text-gray-700">
              {image.name}
            </p>
          ))}
          <label className="flex h-24 cursor-pointer items-center justify-center rounded-lg border border-dashed border-gray-300 bg-gray-50 text-sm text-gray-600">
            {uploading ? "Uploading…" : "Upload an image"}
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) onUpload(file, "image");
                event.target.value = "";
              }}
            />
          </label>
        </div>
      ) : null}
      {type === "video" ? (
        <div className="space-y-3">
          <Field label="Video URL" value={fields.videoUrl} placeholder="https://" onChange={(videoUrl) => onFields({ videoUrl })} />
        </div>
      ) : null}
      {type === "multi-url" ? (
        <div className="space-y-3">
          {fields.links.map((row, index) => (
            <div key={row.id} className="grid grid-cols-[7rem_1fr] gap-2">
              <Input
                value={row.label}
                placeholder="Label"
                onChange={(event) => {
                  const links = fields.links.slice();
                  links[index] = { ...row, label: event.target.value };
                  onFields({ links });
                }}
              />
              <Input
                value={row.url}
                placeholder="https://"
                onChange={(event) => {
                  const links = fields.links.slice();
                  links[index] = { ...row, url: event.target.value };
                  onFields({ links });
                }}
              />
            </div>
          ))}
          <button
            type="button"
            className="text-xs font-medium text-blue-600"
            onClick={() => onFields({ links: [...fields.links, { id: crypto.randomUUID(), label: "", url: "https://" }] })}
          >
            Add link
          </button>
        </div>
      ) : null}
      {type === "socials" ? (
        <div className="space-y-3">
          {fields.socials.map((row, index) => (
            <div key={row.id} className="grid grid-cols-[7.5rem_1fr] gap-2">
              <select
                value={row.network}
                onChange={(event) => {
                  const socials = fields.socials.slice();
                  socials[index] = { ...row, network: event.target.value as SocialNetwork };
                  onFields({ socials });
                }}
                className="h-10 rounded-md border border-gray-200 bg-white px-2 text-sm"
              >
                {NETWORKS.map((network) => (
                  <option key={network.id} value={network.id}>
                    {network.label}
                  </option>
                ))}
              </select>
              <Input
                value={row.url}
                placeholder="https://"
                onChange={(event) => {
                  const socials = fields.socials.slice();
                  socials[index] = { ...row, url: event.target.value };
                  onFields({ socials });
                }}
              />
            </div>
          ))}
          <button
            type="button"
            className="text-xs font-medium text-blue-600"
            onClick={() =>
              onFields({ socials: [...fields.socials, { id: crypto.randomUUID(), network: "custom", url: "" }] })
            }
          >
            Add social
          </button>
        </div>
      ) : null}
      {type === "app" ? (
        <div className="space-y-3">
          <Field label="App Store URL" value={fields.appIos} onChange={(appIos) => onFields({ appIos })} />
          <Field label="Play Store URL" value={fields.appAndroid} onChange={(appAndroid) => onFields({ appAndroid })} />
        </div>
      ) : null}
      {type === "location" ? (
        <div className="space-y-3">
          <Field label="Latitude" value={fields.latitude} onChange={(latitude) => onFields({ latitude })} />
          <Field label="Longitude" value={fields.longitude} onChange={(longitude) => onFields({ longitude })} />
        </div>
      ) : null}

      {typeNeedsHost(type) ? <DynamicOptions fields={fields} onFields={onFields} showWebsite={type === "website"} /> : null}
    </div>
  );
}
