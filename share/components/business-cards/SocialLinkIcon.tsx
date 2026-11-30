import type { LucideIcon } from "lucide-react";
import {
  Globe,
  Linkedin,
  Twitter,
  Facebook,
  Instagram,
  Github,
  Mail,
  Phone,
  MapPin,
  MessageCircle,
  Send,
  Youtube,
  Twitch,
} from "lucide-react";

const ICONS: Record<string, LucideIcon> = {
  linkedin: Linkedin,
  twitter: Twitter,
  facebook: Facebook,
  instagram: Instagram,
  github: Github,
  website: Globe,
  email: Mail,
  phone: Phone,
  address: MapPin,
  location: MapPin,
  link: Globe,
  whatsapp: MessageCircle,
  telegram: Send,
  youtube: Youtube,
  discord: MessageCircle,
  calendly: Globe,
  twitch: Twitch,
  other: Globe,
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
