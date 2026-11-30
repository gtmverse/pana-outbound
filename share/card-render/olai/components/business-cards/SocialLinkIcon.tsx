// Vendored from olai-frontend/components/business-cards/SocialLinkIcon.tsx by scripts/sync-card-render.sh — do not edit here.
import type { LucideIcon } from "lucide-react";
import type { ComponentType } from "react";

import {
  Globe,
} from "lucide-react";

import {
  FaLink,
  FaSkype,
  FaTiktok,
  FaSignalMessenger,
  FaYelp,
  FaThreads,
  FaXTwitter,
  FaGithub,
  FaDiscord,
  FaYoutube,
  FaLinkedinIn,
  FaInstagram,
  FaBehance,
  FaDribbble,
  FaFacebook,
  FaTwitch,
  FaGlobe,
  FaPhone
} from "react-icons/fa6";

import {
  SiCalendly,
  SiSnapchat,
  SiGmail,
  SiGooglemaps,
  SiNotion,
  SiPaypal,
  SiVenmo,
} from "react-icons/si"

import {
  RiTelegram2Fill,
  RiWhatsappFill,
} from "react-icons/ri"

const ICONS: Record<string, ComponentType<{ className?: string }>> = {
  link: FaLink,
  twitter: FaXTwitter,
  instagram: FaInstagram,
  threads: FaThreads,
  linkedin: FaLinkedinIn,
  behance: FaBehance,
  dribbble: FaDribbble,
  facebook: FaFacebook,
  youtube: FaYoutube,
  snapchat: SiSnapchat,
  tiktok: FaTiktok,
  twitch: FaTwitch,
  yelp: FaYelp,
  whatsapp: RiWhatsappFill,
  signal: FaSignalMessenger,
  discord: FaDiscord,
  skype: FaSkype,
  telegram: RiTelegram2Fill,
  github: FaGithub,
  calendly: SiCalendly,
  notion: SiNotion,
  paypal: SiPaypal,
  venmo: SiVenmo,
  email: SiGmail,
  phone: FaPhone,
  location: SiGooglemaps,
  address: SiGooglemaps,
  other: FaGlobe,
};

export function SocialLinkIcon({
  type,
  className,
}: {
  type: string;
  className?: string;
}) {
  const Icon = ICONS[(type || "other").toLowerCase()] ?? Globe;
  return <Icon className={className} />;
}
