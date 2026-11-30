// Vendored from frontend/components/business-cards/templates/JsonCardTemplate.tsx by scripts/sync-card-render.sh — do not edit here.
import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { avatarPhotoSrcForDisplay } from "@/card-render/events/lib/avatar-photo-url";
import { fieldCaption, inkOn, logoForBanner, mixHex, TEMPLATE_DEFAULT_COLORS } from "../color-palettes";
import { linkText as linkDisplayText } from "../linkDisplay";
import type { BusinessCard, CardColors, TemplateProps } from "../types";
import { connectButtonLabel, leadFormEnabled } from "../individualCardActions";
import CardQr from "./CardQr";
import alder from "./editable-business-cards/alder.json";
import bluepoint from "./editable-business-cards/bluepoint.json";
import campus from "./editable-business-cards/campus.json";
import daymark from "./editable-business-cards/daymark.json";
import forma from "./editable-business-cards/forma.json";
import humankind from "./editable-business-cards/humankind.json";
import maya from "./editable-business-cards/maya.json";
import moretti from "./editable-business-cards/moretti.json";
import orbit from "./editable-business-cards/orbit.json";
import panaOlai from "./editable-business-cards/pana-olai.json";
import relay from "./editable-business-cards/relay.json";
import solana from "./editable-business-cards/solana.json";

/**
 * Cards drawn from the layered canvas JSON in `editable-business-cards/`
 * (1080×1920, absolute layer positions). Layers are matched by name and filled
 * with the member's details; sample-only layers with nothing to show are hidden.
 * Image assets are served from /business-card-templates/assets.
 */

export type Layer = {
  id: string;
  type: "text" | "image" | "container" | "button_group";
  name: string;
  layout: { x: number; y: number; width: number; height: number; z_index: number; border_radius?: number; rotation_deg?: number };
  styling: Record<string, any>;
  asset?: { source: string; alt_text?: string };
  interaction?: { type: string; url?: string; target_url?: string; text?: string };
};

export type CardDoc = {
  canvas: { dimensions: { width: number; height: number } };
  brand_theme: { palette: Record<string, string> };
  layers: Layer[];
};

const ASSET_BASE = "/business-card-templates/";
/** Designs reference bundled assets ("assets/…"), app paths ("/card-art/…") or inline data URIs. */
export const assetUrl = (source?: string) => (!source ? "" : /^(\/|data:|https?:)/.test(source) ? source : `${ASSET_BASE}${source}`);
const CARD_WIDTH = 380;

/** What a layer shows: `undefined` keeps the design's sample, `null` hides it. */
type Fill = { text?: string | null; href?: string | null; src?: string | null; node?: ReactNode; onClick?: () => void };

function bioLines(bio?: string) {
  return (bio || "")
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function hrefFor(url: string) {
  const value = url.trim();
  if (!value) return "";
  if (/^(https?:|mailto:|tel:|sms:)/i.test(value)) return value;
  return `https://${value}`;
}

function prettyUrl(url: string) {
  return url.trim().replace(/^https?:\/\//i, "").replace(/\/$/, "");
}

function phoneText(form: BusinessCard) {
  const number = (form.phone_number || "").trim();
  if (!number) return "";
  const code = (form.phone_country_code || "").trim();
  if (!code || number.startsWith(code)) return number;
  return `${code} ${number}`;
}

function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .map((part) => part[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "?"
  );
}

const STRUCTURAL_LINKS = new Set([
  "email", "phone", "website", "address", "location", "caption", "department",
  "accreditations", "hours", "event", "event_date",
]);

const SOCIAL_NAMES: Record<string, string> = {
  linkedin: "LinkedIn", instagram: "Instagram", behance: "Behance", twitter: "Twitter/X", x: "X", github: "GitHub",
};

function socialRows(form: BusinessCard) {
  return (form.social_links || []).filter((row) => {
    const type = String(row.type || "link").toLowerCase();
    return !STRUCTURAL_LINKS.has(type) && Boolean((row.url || "").trim());
  });
}

function socialLabel(type: string, label?: string) {
  const custom = (label || "").trim();
  if (custom && custom.toLowerCase() !== type) return custom;
  return SOCIAL_NAMES[type] || type.replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

async function shareCard(url: string, title: string) {
  if (typeof navigator === "undefined" || !url) return;
  if (navigator.share) {
    try {
      await navigator.share({ title, url });
    } catch {
      /* dismissed */
    }
    return;
  }
  try {
    await navigator.clipboard.writeText(url);
  } catch {
    /* clipboard can be blocked in a preview frame */
  }
}

/** Keep the design's casing and line style: "ALEX MORGAN", "Alex\nMorgan.". */
function styled(sample: string, value: string) {
  let out = value;
  if (/[a-z]/i.test(sample) && sample === sample.toUpperCase()) out = out.toUpperCase();
  return out;
}

function nameLike(sample: string, name: string) {
  let out = name;
  if (sample.includes("\n")) {
    const parts = name.split(/\s+/).filter(Boolean);
    if (parts.length > 1) out = `${parts.slice(0, -1).join(" ")}\n${parts[parts.length - 1]}`;
  }
  if (sample.trim().endsWith(".") && !out.endsWith(".")) out += ".";
  return styled(sample, out);
}

const inside = (inner: Layer, outer: Layer) =>
  inner.layout.x >= outer.layout.x - 2 &&
  inner.layout.y >= outer.layout.y - 2 &&
  inner.layout.x + inner.layout.width <= outer.layout.x + outer.layout.width + 2 &&
  inner.layout.y + inner.layout.height <= outer.layout.y + outer.layout.height + 2;

/** Recolor palette hits when the member changed the template's colors. */
function colorMap(doc: CardDoc, templateId: string, colors?: CardColors) {
  const p = doc.brand_theme.palette;
  const defaults = TEMPLATE_DEFAULT_COLORS[templateId];
  const map = new Map<string, string>();
  const bg = (colors?.background || "").trim();
  if (/^#[0-9a-f]{6}$/i.test(bg) && bg.toLowerCase() !== (defaults?.background || "").toLowerCase()) {
    const ink = inkOn(bg);
    map.set(p.card_surface.toLowerCase(), bg);
    map.set(p.background_primary.toLowerCase(), bg);
    map.set(p.text_primary.toLowerCase(), ink);
    map.set(p.text_secondary.toLowerCase(), mixHex(ink, bg, 0.48));
    map.set(p.divider.toLowerCase(), mixHex(ink, bg, 0.84));
  }
  const accent = (colors?.primary || "").trim();
  if (/^#[0-9a-f]{6}$/i.test(accent) && accent.toLowerCase() !== (defaults?.primary || "").toLowerCase()) {
    map.set(p.primary_accent.toLowerCase(), accent);
    map.set(p.secondary_accent.toLowerCase(), accent);
  }
  return (c?: string) => (c ? map.get(c.toLowerCase()) || c : c);
}

/** Works out what every layer shows for this member. */
export function resolveFills(doc: CardDoc, props: TemplateProps): Map<string, Fill> {
  const { form, qrValue, onSaveContact, onLeadCapture, hideQr, suppressCardQr } = props;
  const fills = new Map<string, Fill>();
  const set = (layer: Layer | undefined, fill: Fill) => layer && fills.set(layer.id, { ...fills.get(layer.id), ...fill });
  const byName = (name: string) => doc.layers.filter((l) => l.name === name);
  const sample = (l: Layer) => String(l.styling.content ?? l.styling.label ?? "");

  const name = form.full_name?.trim() || "Your name";
  const role = form.designation?.trim() || "";
  const company = form.company_name?.trim() || "";
  const location = form.location?.trim() || "";
  const title = form.card_title?.trim() || "";
  const site = form.website?.trim() || "";
  const lines = bioLines(form.bio);
  const text = (value: string, l: Layer) => (value ? styled(sample(l), value) : null);

  byName("Full Name").forEach((l) => set(l, { text: nameLike(sample(l), name) }));
  // Name split over two layers (first names / last name).
  const parts = (form.full_name?.trim() || "Your name").split(/\s+/);
  const last = parts.length > 1 ? parts[parts.length - 1] : "";
  byName("First Name").forEach((l) => set(l, { text: nameLike(sample(l), parts.slice(0, parts.length > 1 ? -1 : undefined).join(" ")) }));
  byName("Last Name").forEach((l) => set(l, { text: last ? nameLike(sample(l), last) : null }));
  byName("Designation and Company").forEach((l) => {
    const sep = sample(l).match(/ (·|\||at) /)?.[1] || "·";
    set(l, { text: text([role, company].filter(Boolean).join(` ${sep} `), l) });
  });
  byName("Bio").forEach((l) => set(l, { text: lines.join(sample(l).includes("\n") ? "\n" : " ") || null }));
  doc.layers.filter((l) => /^Bio Line \d+$/.test(l.name)).forEach((l) => set(l, { text: lines[Number(l.name.split(" ")[2]) - 1] || null }));
  byName("Cover").forEach((l) => form.banner_image_url && set(l, { src: form.banner_image_url }));
  byName("Designation").forEach((l) => set(l, { text: text(role, l) }));
  byName("Company").forEach((l) => set(l, { text: text(company, l) }));
  byName("Location").forEach((l) => set(l, { text: text(location, l) }));
  byName("Company and Location").forEach((l) => set(l, { text: text([company, location].filter(Boolean).join(" · "), l) }));
  byName("Designation and Location").forEach((l) => set(l, { text: text([role, location].filter(Boolean).join(" · "), l) }));
  ["Eyebrow", "Event", "Event Name"].forEach((n) => byName(n).forEach((l) => set(l, { text: text(title, l) })));
  byName("Statement").forEach((l) => set(l, { text: lines.join("\n") || null }));
  byName("Booth Number").forEach((l) => set(l, { text: lines.join(" ") || null }));
  byName("Event Details").forEach((l) => set(l, { text: lines.join("    |    ") || null }));
  [["Resume Heading", "Resume Description"], ["Demo Heading", "Demo Description"]].forEach(([head, rest]) => {
    byName(head).forEach((l) => set(l, { text: lines[0] || null }));
    byName(rest).forEach((l) => set(l, { text: lines.slice(1).join("\n") || null }));
  });
  byName("Product Headline").forEach((l) => set(l, { text: lines[0] || null }));
  byName("Product Subheadline").forEach((l) => set(l, { text: lines[1] || null }));
  byName("Product Description").forEach((l) => set(l, { text: lines.slice(2).join("\n") || null }));
  byName("Portrait Note Text").forEach((l) => set(l, { text: lines.slice(0, 2).join("\n") || null }));
  byName("Portfolio Heading").forEach((l) => set(l, { text: lines.slice(2).join("\n") || null }));

  // Orbit: first bio line is "who I'm here to meet", comma separated; the rest describes it.
  const meet = doc.layers
    .filter((l) => l.type === "button_group" && ["Product builders", "Founders", "Potential collaborators"].includes(l.name))
    .sort((a, b) => a.layout.x - b.layout.x);
  if (meet.length) {
    const tags = (lines[0] || "").split(",").map((t) => t.trim()).filter(Boolean);
    meet.forEach((l, i) => set(l, { text: tags[i] || null }));
    byName("Meet Description").forEach((l) => set(l, { text: lines.slice(1).join("\n") || null }));
    if (!tags.length) byName("Meet Heading").forEach((l) => set(l, { text: null }));
  }

  // Calls to action point at the member's website; without one they are hidden.
  ["Plan a visit", "View résumé", "View my session", "Book a demo", "Explore my portfolio", "Explore Daymark", "Founder Link"].forEach((n) =>
    byName(n).forEach((l) =>
      set(l, {
        text: !site ? null : n === "Explore Daymark" ? (company ? `Explore ${company}` : "Explore") : undefined,
        href: site ? hrefFor(site) : null,
      }),
    ),
  );
  byName("Download PDF").forEach((l) => set(l, { text: null }));

  // Decorative sample copy only shows alongside the detail it dresses up.
  if (!lines.length) {
    ["Mini Planner", "Planner Eyebrow", "Planner Task 1", "Planner Task 2", "Project Postcard", "Project Title", "Project Graphic", "Project Caption", "Portfolio Eyebrow", "Portfolio Divider"].forEach((n) =>
      byName(n).forEach((l) => set(l, { text: null, src: null })),
    );
  }
  if (!title) ["STUDENT", "SPEAKER", "ATTENDEE"].forEach((n) => byName(n).forEach((l) => set(l, { text: null })));
  const hours = (form.social_links || []).find((row) => String(row.type || "").toLowerCase() === "hours");
  byName("Available for projects").forEach((l) => set(l, { text: (hours?.url || hours?.label || "").trim() || null }));

  // Covers use the template banner when there is one.
  ["Coastal Cover", "Hiking Cover"].forEach((n) => byName(n).forEach((l) => form.banner_image_url && set(l, { src: form.banner_image_url })));

  // Brand: the company logo across the mark + name, else the company name.
  const mark = byName("Brand Mark")[0];
  const brand = byName("Brand")[0];
  const logo = avatarPhotoSrcForDisplay(form.company_logo || "");
  if (logo) {
    set(mark, { src: logo, href: site ? hrefFor(site) : null });
    set(brand, { text: null });
  } else {
    set(mark, { src: null });
    set(brand, { text: company || null });
  }

  // Photo
  const photo = avatarPhotoSrcForDisplay(form.avatar_url || form.card_avatar_url || "");
  byName("Profile Picture").forEach((l) => set(l, { src: photo || null, node: photo ? undefined : initials(name) }));

  // QR
  const showQr = Boolean(qrValue) && !hideQr && !suppressCardQr;
  byName("Contact QR Code").forEach((l) => set(l, { src: showQr ? undefined : null }));
  byName("QR Caption").forEach((l) => set(l, { text: showQr ? fieldCaption(form, "qr", sample(l)) : null }));
  if (!showQr) byName("QR Panel").forEach((l) => set(l, { src: null }));
  if (!showQr) ["Connection Label", "Connection Heading", "Connection Description"].forEach((n) => byName(n).forEach((l) => set(l, { text: null })));

  byName("Share Icon").forEach((l) => set(l, { onClick: () => void shareCard(qrValue, name), text: qrValue ? undefined : null }));
  byName("Save my contact").forEach((l) => set(l, { onClick: onSaveContact, text: fieldCaption(form, "save_button", sample(l)) }));
  // Always a button, like Connect on the other templates, even before a handler is wired.
  byName("Connect").forEach((l) => set(l, { onClick: onLeadCapture ?? (() => undefined) }));

  // Contact rows: fill the design's rows top-down with whatever the member has.
  const contacts = [
    { kind: "mail", value: form.work_email?.trim() || "", href: form.work_email ? `mailto:${form.work_email.trim()}` : "" },
    { kind: "phone", value: phoneText(form), href: `tel:${`${form.phone_country_code || ""}${form.phone_number || ""}`.replace(/[^\d+]/g, "")}` },
    { kind: "globe", value: site, href: hrefFor(site), pretty: true },
    { kind: "pin", value: form.address?.trim() || "", href: `https://maps.google.com/?q=${encodeURIComponent(form.address?.trim() || "")}` },
  ].filter((c) => c.value);
  const icons = doc.layers.filter((l) => /^(mail|phone|globe|pin) icon$/.test(l.name)).sort((a, b) => a.layout.y - b.layout.y);
  const designOrder = icons.map((l) => l.name.split(" ")[0]);
  contacts.sort((a, b) => {
    const ia = designOrder.indexOf(a.kind);
    const ib = designOrder.indexOf(b.kind);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
  const iconFor = Object.fromEntries(icons.map((l) => [l.name.split(" ")[0], l.asset?.source]));
  const rows = icons.map((icon) => {
    const mid = icon.layout.y + icon.layout.height / 2;
    return doc.layers.filter(
      (l) =>
        /^Contact (mail|phone|globe|address|arrow)$|icon$/.test(l.name) &&
        l.name !== "download icon" &&
        Math.abs(l.layout.y + l.layout.height / 2 - mid) < 30,
    );
  });
  const dividers = doc.layers.filter((l) => l.name === "Contact Divider").sort((a, b) => a.layout.y - b.layout.y);
  const keepDividers = new Set<string>();
  // Rows holding a different kind of detail than the design drew there (email in the phone row).
  const reassigned = new Set<string>();
  rows.forEach((row, i) => {
    const contact = contacts[i];
    const top = icons[i].layout.y;
    if (contact) {
      const above = [...dividers].reverse().find((d) => d.layout.y <= top);
      const below = dividers.find((d) => d.layout.y > top);
      if (above) keepDividers.add(above.id);
      if (below) keepDividers.add(below.id);
    }
    row.forEach((l) => {
      if (!contact) return set(l, { text: null, src: null });
      if (l.name === "Contact arrow") return;
      if (l.type === "image") {
        if (iconFor[contact.kind]) return set(l, { src: assetUrl(iconFor[contact.kind]) });
        return set(l, contact.kind === "pin" ? { node: "pin" } : {});
      }
      if (l.name === "Contact arrow") return;
      const label = linkDisplayText(form, contact.value, contact.pretty ? prettyUrl : undefined);
      set(l, { text: label, href: contact.href });
      if (icons[i].name.split(" ")[0] !== contact.kind) reassigned.add(l.id);
    });
  });
  if (rows.length) dividers.forEach((d) => !keepDividers.has(d.id) && set(d, { src: null }));

  // Contact details outside an icon row fill by their own kind.
  const byKind = Object.fromEntries(contacts.map((c) => [c.kind, c]));
  ([["Contact mail", "mail"], ["Contact phone", "phone"], ["Contact globe", "globe"], ["Contact address", "pin"]] as const).forEach(([n, kind]) =>
    byName(n).forEach((l) => {
      if (fills.has(l.id)) return;
      const contact = byKind[kind];
      set(l, contact ? { text: linkDisplayText(form, contact.value, contact.pretty ? prettyUrl : undefined), href: contact.href } : { text: null });
    }),
  );

  // Detail rows kept in social_links (event date, hours, department…)
  doc.layers
    .filter((l) => /^Link \w+$/.test(l.name))
    .forEach((l) => {
      const type = l.name.slice(5);
      const row = (form.social_links || []).find((item) => String(item.type || "").toLowerCase() === type);
      set(l, { text: (row?.url || row?.label || "").trim() || null });
    });

  // Social links
  const socials = socialRows(form);
  doc.layers
    .filter((l) => l.name.startsWith("Social "))
    .sort((a, b) => a.layout.y - b.layout.y || a.layout.x - b.layout.x)
    .forEach((l, i) => {
      const row = socials[i];
      if (!row) return set(l, { text: null });
      const type = String(row.type || "link").toLowerCase();
      const arrow = sample(l).includes("↗") ? "  ↗" : "";
      const showsUrl = /^(https?:\/\/|www\.)|\.\w{2,}\//i.test(sample(l));
      set(l, { text: showsUrl ? row.url.trim() : `${socialLabel(type, row.label)}${arrow}`, href: hrefFor(row.url) });
    });

  // Typed social slots ("Social:linkedin", "Social:calendly"): that link's label, or hidden without one.
  // "Social:<type>:link" shows the link itself.
  doc.layers
    .filter((l) => /^Social:\w+(:link)?$/.test(l.name))
    .forEach((l) => {
      const [, kind, part] = l.name.split(":");
      const type = kind.toLowerCase();
      const row = (form.social_links || []).find((item) => String(item.type || "").toLowerCase() === type && (item.url || "").trim());
      if (!row) return set(l, { text: null });
      const link = linkDisplayText(form, row.url, prettyUrl);
      const shown = part === "link" ? link : (row.label || "").trim() || link;
      set(l, { text: shown, href: hrefFor(row.url) });
    });

  // Small captions ("Platform", "Founder Direct") go with the detail directly under them,
  // and with a row that now holds a different kind of detail.
  const hiddenDetails = doc.layers.filter((l) => (l.type === "text" || l.type === "button_group") && (fills.get(l.id)?.text === null || reassigned.has(l.id)));
  doc.layers
    .filter((l) => l.type === "text" && l.name === "Text" && !fills.has(l.id))
    .forEach((caption) => {
      const bottom = caption.layout.y + caption.layout.height;
      if (hiddenDetails.some((d) => Math.abs(d.layout.x - caption.layout.x) <= 10 && Math.abs(d.layout.y - bottom) <= 20)) set(caption, { text: null });
    });

  // Icons go with the detail they label: hide one when the nearest text on its row is hidden.
  const isIcon = (l: Layer) => l.type === "image" && l.layout.width <= 80 && l.layout.height <= 80 && !["Brand Mark", "Profile Picture", "Contact QR Code"].includes(l.name);
  const centerY = (l: Layer) => l.layout.y + l.layout.height / 2;
  const texts = doc.layers.filter((l) => l.type === "text" || l.type === "button_group");
  doc.layers.filter(isIcon).forEach((icon) => {
    if (fills.get(icon.id)?.src) return;
    const gap = (t: Layer) => Math.max(t.layout.x - (icon.layout.x + icon.layout.width), icon.layout.x - (t.layout.x + t.layout.width), 0);
    const nearest = texts
      .filter((t) => Math.abs(centerY(t) - centerY(icon)) < 30 && gap(t) < 400)
      .sort((a, b) => gap(a) - gap(b))[0];
    if (nearest && fills.get(nearest.id)?.text === null) set(icon, { src: null });
  });

  // Panels whose text is all hidden go too.
  doc.layers
    .filter((l) => l.type === "container" && !["Card Surface", "Contact Divider", "Portfolio Divider"].includes(l.name))
    .forEach((panel) => {
      const content = doc.layers.filter((l) => l !== panel && l.type !== "container" && inside(l, panel));
      const hidden = (l: Layer) => fills.get(l.id)?.text === null || fills.get(l.id)?.src === null;
      if (content.length && content.every(hidden)) set(panel, { src: null });
    });

  return fills;
}

function FitText({ text, size, style }: { text: string; size: number; style: CSSProperties }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current?.parentElement;
    const span = ref.current;
    if (!el || !span) return;
    let next = size;
    el.style.fontSize = `${next}px`;
    while (next > size * 0.5 && (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1)) {
      next -= 1;
      el.style.fontSize = `${next}px`;
    }
  }, [text, size]);
  return (
    <span ref={ref} style={style}>
      {text}
    </span>
  );
}

const FONT_STACKS: Record<string, string> = {
  Geist: '"Geist", Arial, sans-serif',
  "Geist Mono": '"Geist Mono", "Courier New", monospace',
  Newsreader: '"Newsreader", Georgia, serif',
};
const fontStack = (family?: string) => FONT_STACKS[family || ""] || family || FONT_STACKS.Geist;

function LayerView({
  layer,
  fill,
  color,
  ink,
  surface,
  brandSpan,
  props,
}: {
  layer: Layer;
  fill: Fill;
  color: (c?: string) => string | undefined;
  ink: string;
  surface: string;
  brandSpan: boolean;
  props: TemplateProps;
}) {
  const { layout: L, styling: s } = layer;
  const box: CSSProperties = {
    position: "absolute",
    left: L.x,
    top: L.y,
    width: L.width,
    height: L.height,
    zIndex: L.z_index,
    borderRadius: L.border_radius,
    transform: L.rotation_deg ? `rotate(${L.rotation_deg}deg)` : undefined,
  };
  const link = (child: ReactNode, style: CSSProperties) => {
    if (fill.onClick) {
      return (
        <button type="button" onClick={fill.onClick} style={{ padding: 0, border: 0, ...style, cursor: "pointer", background: style.background ?? "transparent" }}>
          {child}
        </button>
      );
    }
    const href = fill.href ?? layer.interaction?.url;
    if (fill.href === null || !href || href.startsWith("assets/")) return <div style={style}>{child}</div>;
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} style={{ ...style, textDecoration: "none" }}>
        {child}
      </a>
    );
  };

  const border: CSSProperties = s.border_color ? { border: `${s.border_width || 2}px solid ${color(s.border_color)}`, boxSizing: "border-box" } : {};
  if (layer.type === "container") {
    // Soft glows: `blur` is in canvas px, like the layout.
    const glow: CSSProperties = { opacity: s.opacity, filter: s.blur ? `blur(${s.blur}px)` : undefined, pointerEvents: s.blur ? "none" : undefined };
    return <div style={{ ...box, ...border, ...glow, background: color(s.background_color) }} />;
  }

  if (layer.type === "image") {
    if (layer.name === "Contact QR Code") {
      return (
        <div style={{ ...box, overflow: "hidden", background: "#fff", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <CardQr value={props.qrValue} form={props.form} colors={props.colors || { background: "#ffffff", primary: "#111111", secondary: "#666666", tertiary: "#ffffff" }} size={Math.min(L.width, L.height)} />
        </div>
      );
    }
    if (fill.node === "pin") {
      return (
        <svg style={box} viewBox="0 0 24 24" fill="none" stroke={ink} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M20 10c0 4.99-5.54 10.19-7.4 11.8a1 1 0 0 1-1.2 0C9.54 20.19 4 14.99 4 10a8 8 0 0 1 16 0" />
          <circle cx="12" cy="10" r="3" />
        </svg>
      );
    }
    if (fill.node) {
      return (
        <div style={{ ...box, overflow: "hidden", background: "rgba(0,0,0,0.08)", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: FONT_STACKS.Geist, fontSize: Math.round(L.width / 3), fontWeight: 500 }}>
          {fill.node}
        </div>
      );
    }
    const src = fill.src ?? assetUrl(layer.asset?.source);
    const isLogo = layer.name === "Brand Mark" && fill.src;
    // A logo spans the mark and the brand name beside it when the design has one; otherwise it keeps its slot.
    const style: CSSProperties = isLogo ? { ...box, width: brandSpan ? 420 : L.width, borderRadius: 0 } : { ...box, overflow: "hidden" };
    const img = (
      <img
        src={isLogo ? logoForBanner(src, surface) : src}
        alt={layer.asset?.alt_text || ""}
        style={{ width: "100%", height: "100%", objectFit: s.object_fit || "cover", objectPosition: isLogo ? "left center" : "center 20%", display: "block" }}
      />
    );
    return isLogo ? link(img, style) : <div style={style}>{img}</div>;
  }

  if (layer.type === "button_group") {
    // Buttons with an icon laid over them (Save my contact) read left-aligned.
    const label = fill.text ?? s.label;
    const style: CSSProperties = {
      ...box,
      background: color(s.background_color),
      color: color(s.text_color),
      fontFamily: fontStack(s.font_family),
      fontSize: s.font_size,
      fontWeight: s.font_weight,
      display: "flex",
      alignItems: "center",
      ...border,
      justifyContent: layer.name === "Save my contact" || s.text_align === "left" ? "flex-start" : "center",
      paddingLeft: s.padding_left ?? (layer.name === "Save my contact" || s.text_align === "left" ? 40 : 16),
      paddingRight: 16,
      whiteSpace: "nowrap",
      overflow: "hidden",
    };
    return link(<FitText text={label} size={s.font_size} style={{}} />, style);
  }

  const value = fill.text ?? String(s.content ?? "");
  const style: CSSProperties = {
    ...box,
    color: color(s.color),
    fontFamily: fontStack(s.font_family),
    fontSize: s.font_size,
    fontWeight: s.font_weight,
    fontStyle: s.font_style,
    textAlign: s.text_align,
    lineHeight: s.line_height,
    letterSpacing: s.letter_spacing,
    whiteSpace: "pre-line",
    overflowWrap: "anywhere",
    overflow: "hidden",
  };
  return link(<FitText text={value} size={s.font_size} style={{}} />, style);
}

/**
 * Adds the lead form's Connect button under Save my contact, the same size and shape,
 * outlined in the card's ink. Everything below Save moves down and the card grows to fit.
 */
function withConnect(doc: CardDoc, label: string): CardDoc {
  const save = doc.layers.find((l) => l.name === "Save my contact");
  if (!save || doc.layers.some((l) => l.name === "Connect")) return doc;
  const gap = 28;
  const shift = save.layout.height + gap;
  const saveBottom = save.layout.y + save.layout.height;
  const layers = doc.layers.map((l) => {
    const { y, height } = l.layout;
    if (y >= saveBottom) return { ...l, layout: { ...l.layout, y: y + shift } };
    // Surfaces and panels behind the button stretch with it.
    if (l.type === "container" && y <= save.layout.y && y + height >= saveBottom) return { ...l, layout: { ...l.layout, height: height + shift } };
    return l;
  });
  const ink = doc.brand_theme.palette.text_primary;
  layers.push({
    id: "lead-connect",
    type: "button_group",
    name: "Connect",
    layout: { ...save.layout, y: saveBottom + gap },
    styling: { ...save.styling, background_color: undefined, text_color: ink, border_color: ink, border_width: 3, label },
  });
  const { width, height } = doc.canvas.dimensions;
  return { ...doc, canvas: { ...doc.canvas, dimensions: { width, height: height + shift } }, layers };
}

export function JsonCard({ doc: designed, templateId, ...props }: TemplateProps & { doc: CardDoc; templateId: string }) {
  const doc = leadFormEnabled(props.form) ? withConnect(designed, connectButtonLabel(props.form)) : designed;
  const surface = doc.layers.find((l) => l.name === "Card Surface")!.layout;
  const scale = CARD_WIDTH / surface.width;
  const fills = resolveFills(doc, props);
  const color = colorMap(doc, templateId, props.colors);
  const hasBrandName = doc.layers.some((l) => l.name === "Brand");
  const usesNewsreader = doc.layers.some((l) => l.styling.font_family === "Newsreader");
  return (
    <article
      style={{
        width: CARD_WIDTH,
        height: Math.round(surface.height * scale),
        borderRadius: (surface.border_radius || 0) * scale,
        overflow: "hidden",
        position: "relative",
        background: color(doc.brand_theme.palette.card_surface),
      }}
    >
      {usesNewsreader ? (
        // eslint-disable-next-line @next/next/no-page-custom-font
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Newsreader:ital,wght@0,400;0,500;1,400&display=swap" />
      ) : null}
      <div
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          width: doc.canvas.dimensions.width,
          height: doc.canvas.dimensions.height,
          transform: `scale(${scale}) translate(${-surface.x}px, ${-surface.y}px)`,
          transformOrigin: "top left",
        }}
      >
        {doc.layers
          .filter((l) => {
            const fill = fills.get(l.id);
            return !(fill && (fill.text === null || fill.src === null) && !fill.node);
          })
          .map((l) => (
            <LayerView key={l.id} layer={l} fill={fills.get(l.id) || {}} color={color} ink={color(doc.brand_theme.palette.text_primary) || "currentColor"} surface={color(doc.brand_theme.palette.card_surface) || "#ffffff"} brandSpan={hasBrandName} props={props} />
          ))}
      </div>
    </article>
  );
}

/** The 12 Canvas designs, by template id. */
export const JSON_CARD_DOCS: Record<string, CardDoc> = {
  "template-58": alder as CardDoc,
  "template-59": bluepoint as CardDoc,
  "template-60": campus as CardDoc,
  "template-61": daymark as CardDoc,
  "template-62": forma as CardDoc,
  "template-63": humankind as CardDoc,
  "template-64": maya as CardDoc,
  "template-65": moretti as CardDoc,
  "template-66": orbit as CardDoc,
  "template-67": panaOlai as CardDoc,
  "template-68": relay as CardDoc,
  "template-69": solana as CardDoc,
};

/** Each JSON design reuses the sample person of the hand-coded card it was drawn from. */
export const JSON_TEMPLATE_SAMPLE_SOURCE: Record<string, string> = {
  "template-58": "template-46",
  "template-59": "template-47",
  "template-60": "template-48",
  "template-61": "template-49",
  "template-62": "template-50",
  "template-63": "template-51",
  "template-64": "template-52",
  "template-65": "template-53",
  "template-66": "template-54",
  "template-67": "template-55",
  "template-68": "template-56",
  "template-69": "template-57",
};

export const JSON_CARD_TEMPLATES: Record<string, React.ComponentType<TemplateProps>> = Object.fromEntries(
  Object.entries(JSON_CARD_DOCS).map(([id, doc]) => {
    const Component = (props: TemplateProps) => <JsonCard doc={doc} templateId={id} {...props} />;
    Component.displayName = `JsonCard(${id})`;
    return [id, Component];
  }),
);
