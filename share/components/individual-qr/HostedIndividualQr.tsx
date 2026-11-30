"use client";

import { useEffect, useState } from "react";
import { getApiBaseUrl } from "@/lib/api";

type HostedLink = {
  title: string;
  kind: string;
  trackGps?: boolean;
  locked?: boolean;
  unavailable?: string | null;
  url?: string;
  multiCountry?: boolean;
  countries?: { country: string; url: string }[];
  fileUrl?: string;
  fileName?: string;
  links?: { label: string; url: string }[];
  images?: { url: string; name: string }[];
  videoUrl?: string;
  socials?: { network: string; url: string }[];
  appIos?: string;
  appAndroid?: string;
  vcard?: {
    fullName?: string;
    company?: string;
    jobTitle?: string;
    phone?: string;
    email?: string;
    website?: string;
    address?: string;
  };
};

function unavailableCopy(reason?: string | null) {
  if (reason === "scan_limit") return "This code has reached its scan limit.";
  if (reason === "scheduled") return "This code is not available yet.";
  if (reason === "hours") return "This code is outside its active hours.";
  return "This QR code is no longer available.";
}

export function HostedIndividualQr({ slug }: { slug: string }) {
  const [link, setLink] = useState<HostedLink | null | undefined>(undefined);
  const [password, setPassword] = useState("");
  const [passwordError, setPasswordError] = useState("");

  useEffect(() => {
    let cancelled = false;
    const base = getApiBaseUrl();
    fetch(`${base}/public/individual-qr/${encodeURIComponent(slug)}/`)
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (!cancelled) setLink(data);
      })
      .catch(() => {
        if (!cancelled) setLink(null);
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  useEffect(() => {
    if (!link) return;
    const base = getApiBaseUrl();
    const send = (latitude?: number, longitude?: number) => {
      void fetch(`${base}/public/individual-qr/${encodeURIComponent(slug)}/scan/`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ latitude: latitude ?? null, longitude: longitude ?? null }),
      }).catch(() => undefined);
    };
    if (!link.trackGps || typeof navigator === "undefined" || !navigator.geolocation) {
      send();
      return;
    }
    const timer = window.setTimeout(() => send(), 2500);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        window.clearTimeout(timer);
        send(position.coords.latitude, position.coords.longitude);
      },
      () => {
        window.clearTimeout(timer);
        send();
      },
      { timeout: 2000, maximumAge: 60_000 },
    );
    return () => window.clearTimeout(timer);
  }, [link, slug]);

  useEffect(() => {
    if (!link || link.locked || link.unavailable) return;
    if (link.kind === "website" && link.url && !link.multiCountry) {
      window.location.replace(link.url);
    }
  }, [link]);

  async function unlock() {
    setPasswordError("");
    const base = getApiBaseUrl();
    const response = await fetch(`${base}/public/individual-qr/${encodeURIComponent(slug)}/unlock/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    });
    if (!response.ok) {
      setPasswordError("Incorrect password");
      return;
    }
    setLink(await response.json());
  }

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col px-5 py-16">
      {link === undefined ? (
        <p className="text-sm text-gray-500">Loading…</p>
      ) : link === null ? (
        <p className="text-sm text-gray-500">This QR code is no longer available.</p>
      ) : link.unavailable ? (
        <p className="text-sm text-gray-500">{unavailableCopy(link.unavailable)}</p>
      ) : link.locked ? (
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            void unlock();
          }}
        >
          <h1 className="text-xl font-semibold text-gray-900">{link.title || "Protected link"}</h1>
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Password"
            className="h-10 w-full rounded-lg border border-gray-200 px-3 text-sm"
          />
          {passwordError ? <p className="text-xs text-red-600">{passwordError}</p> : null}
          <button type="submit" className="h-10 rounded-lg bg-gray-900 px-4 text-sm font-medium text-white">
            Continue
          </button>
        </form>
      ) : (
        <HostedBody link={link} />
      )}
    </main>
  );
}

function HostedBody({ link }: { link: HostedLink }) {
  if (link.kind === "file" && link.fileUrl) {
    return (
      <>
        <h1 className="text-xl font-semibold text-gray-900">{link.title || "File"}</h1>
        <a href={link.fileUrl} className="mt-6 inline-flex h-10 items-center justify-center rounded-lg bg-gray-900 px-4 text-sm font-medium text-white">
          {link.fileName ? `Download ${link.fileName}` : "Download file"}
        </a>
      </>
    );
  }
  if (link.kind === "images") {
    return (
      <>
        <h1 className="text-xl font-semibold text-gray-900">{link.title || "Images"}</h1>
        <div className="mt-6 grid grid-cols-2 gap-3">
          {(link.images || []).map((image) => (
            <img key={image.url} src={image.url} alt={image.name || ""} className="aspect-square w-full rounded-lg object-cover" />
          ))}
        </div>
      </>
    );
  }
  if (link.kind === "video" && link.videoUrl) {
    const file = /\.(mp4|webm|ogg)(\?|$)/i.test(link.videoUrl);
    return (
      <>
        <h1 className="text-xl font-semibold text-gray-900">{link.title || "Video"}</h1>
        {file ? (
          <video src={link.videoUrl} controls className="mt-6 w-full rounded-lg" />
        ) : (
          <a href={link.videoUrl} className="mt-6 text-sm font-medium text-blue-600">
            Open video
          </a>
        )}
      </>
    );
  }
  if (link.kind === "vcard") {
    const card = link.vcard || {};
    return (
      <>
        <h1 className="text-xl font-semibold text-gray-900">{card.fullName || link.title || "Contact"}</h1>
        <p className="mt-1 text-sm text-gray-500">{card.jobTitle}</p>
        <ul className="mt-6 space-y-2 text-sm text-gray-800">
          {card.phone ? <li>{card.phone}</li> : null}
          {card.email ? <li>{card.email}</li> : null}
          {card.website ? <li>{card.website}</li> : null}
          {card.company ? <li>{card.company}</li> : null}
          {card.address ? <li>{card.address}</li> : null}
        </ul>
      </>
    );
  }
  if (link.kind === "app") {
    return (
      <>
        <h1 className="text-xl font-semibold text-gray-900">{link.title || "App"}</h1>
        <div className="mt-6 flex flex-col gap-2">
          {link.appIos ? (
            <a href={link.appIos} className="inline-flex h-10 items-center justify-center rounded-lg bg-gray-900 text-sm text-white">
              App Store
            </a>
          ) : null}
          {link.appAndroid ? (
            <a href={link.appAndroid} className="inline-flex h-10 items-center justify-center rounded-lg border text-sm">
              Google Play
            </a>
          ) : null}
        </div>
      </>
    );
  }
  const rows =
    link.kind === "socials"
      ? (link.socials || []).map((item) => ({ label: item.network || item.url, url: item.url }))
      : link.kind === "website" && link.multiCountry
        ? [
            ...(link.url ? [{ label: "Default", url: link.url }] : []),
            ...(link.countries || []).filter((item) => item.url).map((item) => ({ label: item.country || item.url, url: item.url })),
          ]
        : link.links || [];
  return (
    <>
      <h1 className="text-xl font-semibold text-gray-900">{link.title || "Shared link"}</h1>
      <ul className="mt-6 divide-y divide-gray-100 rounded-lg border border-gray-200 bg-white">
        {rows.map((item) => (
          <li key={`${item.label}-${item.url}`}>
            <a href={item.url} className="block px-4 py-3 text-sm text-gray-900 hover:bg-gray-50">
              <span className="block font-medium">{item.label || item.url}</span>
              <span className="mt-0.5 block truncate text-xs text-gray-500">{item.url}</span>
            </a>
          </li>
        ))}
      </ul>
    </>
  );
}
