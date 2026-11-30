import {
  ChangeEvent,
  FormEvent,
  ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  BriefcaseBusiness,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Globe,
  ImagePlus,
  Image as ImageIcon,
  Palette,
  Loader2,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  Plus,
  Share2,
  Trash2,
  User,
  Link,
  Building2,
} from "lucide-react";
import toast from "react-hot-toast";
import onboardingService from "@/lib/onboardingService";
import apiClient from "@/lib/apiClient";
import { PhoneCountryCodeSelect } from "@/components/ui/phone-country-code-select";
import { getDialCodeForIso, getIsoForDialCode } from "@/lib/phoneDialCodes";
import { UserAvatar } from "@/components/ui/user-avatar";
import { avatarPhotoSrcForDisplay } from "@/lib/avatar-photo-url";
import { ProfilePictureEditor } from "@/components/settings/profile-picture-editor";
import BusinessCardPreview from "@/components/business-cards/BusinessCardPreview";
import { downloadVCardFile } from "@/lib/downloadVCard";
import { resolveBusinessCardTemplate } from "@/components/business-cards/templates-config";
import { OnboardingCardStyleSvg } from "@/components/onboarding/OnboardingCardStyleSvg";
import { OnboardingPhoneFrame } from "@/components/onboarding/OnboardingPhoneFrame";
import {
  DEFAULT_COLORS,
  TEMPLATE_DEFAULT_COLORS,
} from "@/components/business-cards/color-palettes";
import { accentToCardColors } from "@/components/business-cards/SimpleThemeTab";
import type {
  BusinessCard,
  BusinessCardTemplate,
  CardColors,
} from "@/components/business-cards/types";
import {
  BUSINESS_CARD_LINK_GROUPS,
  type LinkGroupId,
} from "@/lib/businessCardLinkGroups";
import {
  labelForSocialType,
  placeholderForSocialLinkInput,
} from "@/lib/businessCardSocialLinks";
import { SocialLinkIcon } from "@/components/business-cards/SocialLinkIcon";
import { Switch } from "@/components/ui/switch";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

const BUSINESS_CARD_AVATAR_GROUP = "business-card-avatars";
const BUSINESS_CARD_LOGO_GROUP = "business-card-logos";
const BUSINESS_CARD_COVER_GROUP = "business-card-covers";
const ONBOARDING_EXTRA_LINK_TYPES = ["link", "github"] as const;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_LOGO_BYTES = 2 * 1024 * 1024;

const DEFAULT_SOCIAL_TYPES = ["instagram", "linkedin"] as const;

/** Temporarily hide Messaging / Business / Payment in onboarding. Flip to true to restore. */
const SHOW_MESSAGING_BUSINESS_PAYMENT_SECTIONS = false;

const CONTACT_LINK_TYPES = new Set([
  "email",
  "phone",
  "location",
  "address",
  "website",
]);

const BRAND_SWATCHES = [
  "#1e3a8a",
  "#312e81",
  "#134e4a",
  "#FFDF3C",
  "#94FF3C",
  "#3CECFF",
  "#3CA1FF",
  "#9E3CFF",
  "#FF3CFC",
  "#FF3C53",
];

const ONBOARDING_CARD_STYLES = [
  { id: "template-13", name: "QR Top" },
  { id: "template-15", name: "QR Side" },
  { id: "template-14", name: "QR Bottom" },
] as const;

type SectionId =
  | "details"
  | "look"
  | "contact"
  | "social"
  | "messaging"
  | "business"
  | "payment";

type OnboardingLinkRow = {
  type: string;
  url: string;
  enabled: boolean;
};

export interface IndividualBusinessCardFormData {
  full_name: string;
  designation: string;
  company_name: string;
  bio: string;
  phone_country_code: string;
  phone_number: string;
  work_email: string;
  website: string;
  location: string;
  social_links: Array<{ type: string; url: string }>;
  layout_id: string;
  colors: CardColors;
  card_avatar_url: string;
  company_logo: string;
  banner_image_url?: string;
}

interface FormErrors {
  full_name?: string;
  designation?: string;
  company_name?: string;
  work_email?: string;
  phone_number?: string;
  submit?: string;
}

interface IndividualBusinessCardSetupProps {
  onComplete: (data: IndividualBusinessCardFormData) => void;
  onSkip: () => void;
  loading?: boolean;
  initialName?: string;
  initialEmail?: string;
  initialCompany?: string;
  workspaceId?: string | null;
  /** 2 when a payment step follows (paywall); 1 on the Free plan. */
  totalSteps?: number;
}

async function uploadImageToS3(
  workspaceId: string,
  file: File,
  groupId: string,
): Promise<{ publicUrl: string }> {
  const presigned = (await apiClient.post(
    `/v1/${workspaceId}/attachments/presigned-url/`,
    {
      workspaceId,
      fileName: file.name,
      fileType: file.type,
      groupId,
    },
  )) as { url: string; s3Key: string; publicUrl: string };

  const s3Res = await fetch(presigned.url, {
    method: "PUT",
    headers: { "Content-Type": file.type },
    body: file,
  });
  if (!s3Res.ok) throw new Error("Upload failed");
  return { publicUrl: presigned.publicUrl };
}

function defaultSocialRows(
  existing?: Array<{ type: string; url: string }>,
): OnboardingLinkRow[] {
  const byType = new Map(
    (existing || []).map((l) => [String(l.type || "").toLowerCase(), l.url]),
  );
  const rows: OnboardingLinkRow[] = DEFAULT_SOCIAL_TYPES.map((type) => ({
    type,
    url: byType.get(type) || "",
    enabled: type === "instagram" || Boolean(byType.get(type)),
  }));
  const seen = new Set<string>(DEFAULT_SOCIAL_TYPES);
  for (const link of existing || []) {
    const t = String(link.type || "").toLowerCase();
    if (seen.has(t) || CONTACT_LINK_TYPES.has(t)) continue;
    seen.add(t);
    rows.push({
      type: link.type,
      url: link.url || "",
      enabled: Boolean((link.url || "").trim()),
    });
  }
  return rows;
}

function typesForGroup(groupId: LinkGroupId): string[] {
  return (
    BUSINESS_CARD_LINK_GROUPS.find((g) => g.id === groupId)?.types.map(
      (t) => t.type,
    ) || []
  );
}

function visiblePayloadLinks(rows: OnboardingLinkRow[]) {
  return rows
    .filter((l) => l.enabled && (l.url || "").trim())
    .map((l) => ({ type: l.type, url: l.url.trim() }));
}

export default function IndividualBusinessCardSetup({
  onComplete,
  onSkip,
  loading = false,
  initialName = "",
  initialEmail = "",
  initialCompany = "",
  workspaceId = null,
  totalSteps = 2,
}: IndividualBusinessCardSetupProps) {
  const isFinalStep = totalSteps <= 1;
  const saved = onboardingService.getBusinessCard();

  const [selectedTemplate, setSelectedTemplate] = useState<BusinessCardTemplate>(
    () =>
      resolveBusinessCardTemplate(
        saved?.layout_id || ONBOARDING_CARD_STYLES[0].id,
      ),
  );
  const [colors, setColors] = useState<CardColors>(() => {
    if (saved?.colors && typeof saved.colors === "object") {
      return { ...DEFAULT_COLORS, ...saved.colors };
    }
    const layout = saved?.layout_id || ONBOARDING_CARD_STYLES[0].id;
    return TEMPLATE_DEFAULT_COLORS[layout] || DEFAULT_COLORS;
  });
  const [userPickedBrandColor, setUserPickedBrandColor] = useState(
    () => Boolean(saved?.colors && typeof saved.colors === "object"),
  );

  const [form, setForm] = useState({
    full_name: saved?.full_name || initialName || "",
    designation: saved?.designation || "",
    company_name: saved?.company_name || initialCompany || "",
    bio: saved?.bio || "",
    phone_country_code: saved?.phone_country_code || "+1",
    phone_number: saved?.phone_number || "",
    work_email: saved?.work_email || initialEmail || "",
    website: saved?.website || "",
    location: saved?.location || "",
    card_avatar_url: saved?.card_avatar_url || "",
    company_logo: saved?.company_logo || "",
    banner_image_url: saved?.banner_image_url || "",
  });
  const [socialLinks, setSocialLinks] = useState<OnboardingLinkRow[]>(() =>
    defaultSocialRows(saved?.social_links),
  );
  const [errors, setErrors] = useState<FormErrors>({});
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [logoUploading, setLogoUploading] = useState(false);
  const [coverUploading, setCoverUploading] = useState(false);
  const [avatarEditorOpen, setAvatarEditorOpen] = useState(false);
  const [avatarEditorImageSrc, setAvatarEditorImageSrc] = useState("");
  const [openSections, setOpenSections] = useState<Set<SectionId>>(
    () => new Set(["details"]),
  );
  const avatarFileInputRef = useRef<HTMLInputElement>(null);
  const logoFileInputRef = useRef<HTMLInputElement>(null);
  const coverFileInputRef = useRef<HTMLInputElement>(null);

  const patchForm = (patch: Partial<typeof form>) => {
    setForm((prev) => ({ ...prev, ...patch }));
    for (const key of Object.keys(patch)) {
      if (errors[key as keyof FormErrors]) {
        setErrors((prev) => ({ ...prev, [key]: undefined }));
      }
    }
  };

  const payloadBase = useMemo((): IndividualBusinessCardFormData => {
    return {
      ...form,
      social_links: visiblePayloadLinks(socialLinks),
      layout_id: selectedTemplate.id,
      colors,
      card_avatar_url: form.card_avatar_url,
      company_logo: form.company_logo,
    };
  }, [form, socialLinks, selectedTemplate.id, colors]);

  useEffect(() => {
    const hasData =
      form.full_name ||
      form.designation ||
      form.company_name ||
      form.work_email ||
      form.phone_number ||
      form.website ||
      form.location ||
      form.bio ||
      form.card_avatar_url ||
      form.company_logo ||
      form.banner_image_url ||
      socialLinks.some((l) => l.url);
    if (hasData) {
      onboardingService.saveBusinessCard(payloadBase);
    }
  }, [payloadBase, form, socialLinks]);

  const previewForm = useMemo((): BusinessCard => {
    return {
      full_name: form.full_name,
      designation: form.designation,
      company_name: form.company_name,
      bio: form.bio,
      phone_country_code: form.phone_country_code,
      phone_number: form.phone_number,
      work_email: form.work_email,
      website: form.website,
      location: form.location,
      social_links: visiblePayloadLinks(socialLinks),
      layout_id: selectedTemplate.id,
      colors,
      card_avatar_url: form.card_avatar_url || null,
      company_logo: form.company_logo || "/images/pana-olai-black.svg",
      banner_image_url: form.banner_image_url || "",
      avatar_url: avatarPhotoSrcForDisplay(form.card_avatar_url) || undefined,
    };
  }, [form, socialLinks, selectedTemplate.id, colors]);

  const handleSelectTemplate = (template: BusinessCardTemplate) => {
    setSelectedTemplate(template);
    if (!userPickedBrandColor) {
      setColors(TEMPLATE_DEFAULT_COLORS[template.id] || DEFAULT_COLORS);
    }
  };

  const handleAvatarFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!workspaceId) {
      toast.error("Workspace not ready yet — try again in a moment");
      return;
    }
    if (!file.type.startsWith("image/")) {
      toast.error("Please choose an image file");
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      toast.error("Image must be 5 MB or smaller");
      return;
    }
    const objectUrl = URL.createObjectURL(file);
    setAvatarEditorImageSrc(objectUrl);
    setAvatarEditorOpen(true);
  };

  const handleAvatarEditorCancel = () => {
    if (avatarEditorImageSrc?.startsWith("blob:")) {
      URL.revokeObjectURL(avatarEditorImageSrc);
    }
    setAvatarEditorImageSrc("");
    setAvatarEditorOpen(false);
  };

  const handleAvatarEditorApply = async (editedFile: File) => {
    if (!workspaceId) return;
    if (avatarEditorImageSrc?.startsWith("blob:")) {
      URL.revokeObjectURL(avatarEditorImageSrc);
    }
    setAvatarEditorImageSrc("");
    setAvatarEditorOpen(false);
    setAvatarUploading(true);
    try {
      const { publicUrl } = await uploadImageToS3(
        workspaceId,
        editedFile,
        BUSINESS_CARD_AVATAR_GROUP,
      );
      patchForm({ card_avatar_url: publicUrl });
      toast.success("Photo uploaded");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setAvatarUploading(false);
    }
  };

  const handleLogoFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!workspaceId) {
      toast.error("Workspace not ready yet — try again in a moment");
      return;
    }
    if (
      !file.type.startsWith("image/") &&
      !file.name.toLowerCase().endsWith(".svg")
    ) {
      toast.error("Please choose a JPG, PNG, or SVG file");
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      toast.error("Logo must be 2 MB or smaller");
      return;
    }
    setLogoUploading(true);
    try {
      const { publicUrl } = await uploadImageToS3(
        workspaceId,
        file,
        BUSINESS_CARD_LOGO_GROUP,
      );
      patchForm({ company_logo: publicUrl });
      toast.success("Logo uploaded");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setLogoUploading(false);
    }
  };

  const handleCoverFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!workspaceId) {
      toast.error("Workspace not ready yet — try again in a moment");
      return;
    }
    if (!file.type.startsWith("image/")) {
      toast.error("Please choose a JPG or PNG file");
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      toast.error("Cover must be 5 MB or smaller");
      return;
    }
    setCoverUploading(true);
    try {
      const { publicUrl } = await uploadImageToS3(
        workspaceId,
        file,
        BUSINESS_CARD_COVER_GROUP,
      );
      patchForm({ banner_image_url: publicUrl });
      toast.success("Cover uploaded");
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setCoverUploading(false);
    }
  };

  const updateSocialUrl = (index: number, url: string) => {
    setSocialLinks((prev) =>
      prev.map((row, i) => (i === index ? { ...row, url } : row)),
    );
  };

  const toggleSocialEnabled = (index: number, enabled: boolean) => {
    setSocialLinks((prev) =>
      prev.map((row, i) => (i === index ? { ...row, enabled } : row)),
    );
  };

  const removeSocialRow = (index: number) => {
    setSocialLinks((prev) => prev.filter((_, i) => i !== index));
  };

  const addSocialRow = (type: string) => {
    setSocialLinks((prev) => {
      if (prev.some((l) => l.type === type && !l.url)) return prev;
      return [...prev, { type, url: "", enabled: true }];
    });
  };

  const toggleSection = (id: SectionId) => {
    setOpenSections((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const openSection = (id: SectionId) => {
    setOpenSections((prev) => new Set(prev).add(id));
  };

  const validate = () => {
    const next: FormErrors = {};
    if (!form.full_name.trim()) next.full_name = "Full name is required";
    if (!form.work_email.trim()) {
      next.work_email = "Email is required";
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.work_email)) {
      next.work_email = "Please enter a valid email";
    }
    const digits = form.phone_number.replace(/\D/g, "");
    if (form.phone_number.trim() && (digits.length < 7 || digits.length > 15)) {
      next.phone_number = "Please enter a valid phone number";
    }
    if (form.website.trim()) {
      const site = form.website.trim().startsWith("http")
        ? form.website.trim()
        : `https://${form.website.trim()}`;
      try {
        new URL(site);
      } catch {
        next.submit = "Please enter a valid website URL";
      }
    }
    setErrors(next);
    if (next.full_name) {
      openSection("details");
    }
    if (next.work_email || next.phone_number || next.submit) {
      openSection("contact");
    }
    return Object.keys(next).length === 0;
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (loading) return;
    if (!validate()) {
      const msgs: string[] = [];
      if (!form.full_name.trim()) msgs.push("Full name");
      if (!form.work_email.trim()) msgs.push("Email");
      toast.error(
        msgs.length
          ? `Please fill in: ${msgs.join(", ")}`
          : "Please fix the highlighted fields",
      );
      requestAnimationFrame(() => {
        const el = document.querySelector("[data-field-error=true]");
        el?.scrollIntoView?.({ behavior: "smooth", block: "center" });
      });
      return;
    }
    const payload = {
      ...payloadBase,
      social_links: visiblePayloadLinks(socialLinks),
    };
    onboardingService.saveBusinessCard(payload);
    onComplete(payload);
  };

  const greetName =
    (form.full_name || initialName || "").trim().split(/\s+/)[0] || "there";

  const linkTypesFor = (groupId: LinkGroupId) => {
    const types = typesForGroup(groupId);
    if (groupId !== "social") return types;
    return [...types, ...ONBOARDING_EXTRA_LINK_TYPES];
  };

  const rowsForGroup = (groupId: LinkGroupId) => {
    const allowed = new Set(linkTypesFor(groupId));
    return socialLinks
      .map((row, index) => ({ row, index }))
      .filter(({ row }) => allowed.has(row.type.toLowerCase()));
  };

  const addableTypesForGroup = (groupId: LinkGroupId) => {
    const used = new Set(socialLinks.map((l) => l.type.toLowerCase()));
    return linkTypesFor(groupId).filter((type) => !used.has(type));
  };

  const selectedSwatch = BRAND_SWATCHES.find(
    (hex) => hex.toLowerCase() === (colors.primary || "").toLowerCase(),
  );

  return (
    <div className="relative min-h-full bg-[#FFF9F6] font-poppins overflow-hidden">
      {/* Ambient soft peach/orange gradient blur accents from Image #2 */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        {/* Soft glow behind the top-left heading & phone preview */}
        <div
          className="absolute -left-24 top-16 h-[520px] w-[520px] rounded-full opacity-60 blur-[100px]"
          style={{
            background:
              "radial-gradient(circle, #FFE4D6 0%, #FFF1E8 55%, transparent 75%)",
          }}
        />
        {/* Secondary warm ambient glow behind the phone preview bottom */}
        <div
          className="absolute left-12 top-[440px] h-[460px] w-[460px] rounded-full opacity-50 blur-[120px]"
          style={{
            background:
              "radial-gradient(circle, #FFDEC9 0%, #FFF5EE 60%, transparent 80%)",
          }}
        />
        {/* Soft warm glow on the top-right behind header / form corner */}
        <div
          className="absolute -right-24 -top-20 h-[560px] w-[560px] rounded-full opacity-45 blur-[120px]"
          style={{
            background:
              "radial-gradient(circle, #FFE8DB 0%, #FFF7F2 60%, transparent 80%)",
          }}
        />
        {/* Subtle accent glow towards bottom right */}
        <div
          className="absolute right-1/4 -bottom-24 h-[440px] w-[440px] rounded-full opacity-35 blur-[110px]"
          style={{
            background:
              "radial-gradient(circle, #FFE5D8 0%, #FFF9F6 65%, transparent 85%)",
          }}
        />
      </div>

      <div className="relative z-10 mx-auto max-w-[1600px] px-6 py-6 lg:px-12 lg:py-8">
        <div className="mb-6 flex items-center justify-between gap-4">
          <img
            src="/images/pana-olai-black.svg"
            alt="Pana Olai"
            className="h-8 w-auto object-contain"
          />
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={onSkip}
              disabled={loading}
              className="text-sm text-black/45 transition-colors hover:text-black disabled:opacity-40"
            >
              Skip for now
            </button>
            <span className="inline-flex h-[30px] items-center gap-2 rounded-full border border-[#E56339] bg-[#E56339] px-3.5 text-[12px] font-medium text-white">
              <span className="h-1.5 w-1.5 rounded-full bg-white" aria-hidden />
              {isFinalStep ? "Onboarding" : `Onboarding Step 1 of ${totalSteps}`}
            </span>
          </div>
        </div>

        <div className="flex flex-col gap-8 lg:flex-row lg:items-start lg:gap-16">
          <div className="relative z-0 flex w-full shrink-0 flex-col mt-[24px] gap-12 lg:sticky lg:top-8 lg:w-[320px] xl:w-[340px]">
            <div className="relative w-fit max-w-[280px]">
              <h1 className="relative z-10 text-[30px] font-semibold leading-[133.333%] tracking-normal text-black opacity-[0.8]">
                Create your first Olai
              </h1>
              <p className="relative z-10 mt-3 text-sm leading-relaxed text-black/60">
                Share who you are, capture who you meet and keep the context
                for your next conversation.
              </p>
            </div>
            <div className="relative">
              <div className="relative z-[1]">
                <OnboardingPhoneFrame>
                  <BusinessCardPreview
                    form={previewForm}
                    template={selectedTemplate}
                    colors={colors}
                    id="onboarding-preview"
                    bannerImageUrl={form.banner_image_url || undefined}
                    hideQr={false}
                    canvasOnly
                    requireCardActions
                    onSaveContact={() => downloadVCardFile(previewForm)}
                  />
                </OnboardingPhoneFrame>
              </div>
            </div>
          </div>

          <form
            onSubmit={handleSubmit}
            className="relative z-10 min-w-0 flex-1 rounded-[28px] bg-white p-5 shadow-[0_8px_30px_rgba(0,0,0,0.04)] sm:p-7 lg:p-8"
          >
            <div className="mb-6">
              <h2 className="text-[20px] font-semibold text-black opacity-[0.8]">
                Hey {greetName}!
              </h2>
              <p className="mt-1 text-[12px] text-black opacity-[0.6]">
                Add your details and make it yours. You can edit this card and
                create more cards inside Olai anytime.
              </p>
            </div>

            <div className="flex flex-col gap-4">
              <AccordionSection
                title="Your details"
                subtitle="Tell people who you are and what you do."
                icon={<User className="h-4 w-4" />}
                open={openSections.has("details")}
                onToggle={() => toggleSection("details")}
              >
                <div className="flex flex-wrap items-start gap-6">
                  <div className="flex w-full flex-col items-center sm:w-[162px] sm:shrink-0 sm:items-stretch">
                    <input
                      ref={avatarFileInputRef}
                      type="file"
                      accept="image/*"
                      className="sr-only"
                      onChange={handleAvatarFileChange}
                      disabled={avatarUploading || !workspaceId}
                    />
                    <button
                      type="button"
                      disabled={avatarUploading || !workspaceId}
                      onClick={() => avatarFileInputRef.current?.click()}
                      className="flex w-full max-w-full flex-col items-center rounded-[10px] border border-[#E8E8E8] bg-white pb-5 text-center hover:border-[#d4d4d4] disabled:opacity-60"
                    >
                      <div className="relative flex h-[172.50px] w-[129px] items-center justify-center">
                        <div className="mb-3 relative h-[125px] w-[125px] overflow-hidden rounded-[10px] bg-[#F6F6F6]">
                          {!avatarUploading ? (
                            <UserAvatar
                              name={form.full_name}
                              email={form.work_email}
                              toneSeed={`${form.full_name}|${form.work_email}`}
                              src={
                                avatarPhotoSrcForDisplay(form.card_avatar_url) ||
                                undefined
                              }
                              size="2xl"
                              rounded="lg"
                              className="mb-2 !h-[125px] !w-[125px] !rounded-[10px] !bg-[#F6F6F6] text-lg [&>span]:!bg-[#F6F6F6] [&>span]:!text-[#6B6B6B]"
                            />
                          ) : (
                            <div className="absolute inset-0 flex items-center justify-center">
                              <Loader2 className="h-5 w-5 animate-spin text-[#111111]" />
                            </div>
                          )}
                        </div>
                      </div>
                      <span className="-mt-2 text-[12px] leading-[150%] text-black">
                        Change photo
                      </span>
                      <span className="mt-1 text-[8px] text-black opacity-[0.4]">
                        JPG or PNG, up to 5MB
                      </span>
                    </button>
                    {form.card_avatar_url ? (
                      <button
                        type="button"
                        className="mt-2 text-xs text-[#9ca3af] hover:text-[#111111]"
                        onClick={() => patchForm({ card_avatar_url: "" })}
                      >
                        Remove
                      </button>
                    ) : null}
                  </div>

                  <div className="flex min-w-[220px] flex-1 basis-[200px] flex-col gap-3">
                    <Field
                      label="Full name"
                      required
                      error={errors.full_name}
                      value={form.full_name}
                      onChange={(v) => patchForm({ full_name: v })}
                      placeholder="Divya"
                      icon={<User className="h-4 w-4 text-[#b0b0b0]" />}
                    />
                    <Field
                      label="Job title"
                      error={errors.designation}
                      value={form.designation}
                      onChange={(v) => patchForm({ designation: v })}
                      placeholder="Your role"
                      icon={<BriefcaseBusiness className="h-4 w-4 text-[#b0b0b0]" />}
                    />
                    <Field
                      label="Company"
                      error={errors.company_name}
                      value={form.company_name}
                      onChange={(v) => patchForm({ company_name: v })}
                      placeholder="Nova Technologies"
                      icon={<Building2 className="h-4 w-4 text-[#b0b0b0]" />}
                    />
                  </div>

                  <div className="flex min-h-[188px] min-w-[220px] flex-1 basis-[300px] flex-col">
                    <label className="mb-1.5 block text-sm text-[#1a1a1a]">
                      Bio
                    </label>
                    <div className="relative min-h-[194px] flex-1">
                      <textarea
                        value={form.bio}
                        onChange={(e) =>
                          patchForm({ bio: e.target.value.slice(0, 200) })
                        }
                        maxLength={200}
                        placeholder="A line or two about you (optional)"
                        className="absolute inset-0 h-full w-full resize-none rounded-[10px] border border-[#E8E8E8] px-3 py-2.5 pb-7 text-sm text-[#1a1a1a] placeholder:text-[#b0b0b0] focus:border-[#111111] focus:outline-none"
                      />
                      <span className="pointer-events-none absolute bottom-2.5 right-3 text-[11px] text-[#b0b0b0]">
                        {form.bio.length}/200
                      </span>
                    </div>
                  </div>
                </div>
              </AccordionSection>

              <AccordionSection
                title="Customize your look"
                subtitle="Add your logo, pick a style and choose your colours."
                icon={<Palette className="h-4 w-4" />}
                open={openSections.has("look")}
                onToggle={() => toggleSection("look")}
              >
                <div className="[container-type:inline-size]">
                  <div className="flex flex-wrap items-start gap-x-14 gap-y-6">
                    <div className="w-full min-w-0 sm:w-auto sm:shrink-0">
                      <p className="mb-2.5 text-sm text-black">Cover</p>
                      <input
                        ref={coverFileInputRef}
                        type="file"
                        accept="image/png,image/jpeg"
                        className="sr-only"
                        onChange={handleCoverFileChange}
                        disabled={coverUploading || !workspaceId}
                      />
                      <button
                        type="button"
                        disabled={coverUploading || !workspaceId}
                        onClick={() => coverFileInputRef.current?.click()}
                        className="flex h-[79px] w-full max-w-[220px] items-center gap-3 rounded-[10px] border-2 border-dashed border-[#d4d4d4] px-4 text-left text-[#8a8a8a] hover:border-[#111111] hover:text-[#111111] disabled:opacity-60"
                      >
                        {coverUploading ? (
                          <Loader2 className="h-6 w-6 shrink-0 animate-spin" />
                        ) : form.banner_image_url ? (
                          <img
                            src={form.banner_image_url}
                            alt="Cover"
                            className="h-10 w-10 shrink-0 rounded-md object-cover"
                          />
                        ) : (
                          <ImagePlus className="h-6 w-6 shrink-0 text-[#2d2c2c]" />
                        )}
                        <span className="min-w-0 flex flex-col gap-2">
                          <span className="block text-[12px] text-black">
                            Upload cover
                          </span>
                          <span className="block text-[10px] text-black opacity-[0.4]">
                            JPG or PNG, up to 5MB
                          </span>
                        </span>
                      </button>
                      {form.banner_image_url ? (
                        <button
                          type="button"
                          className="mt-2 text-xs text-[#9ca3af] hover:text-[#111111]"
                          onClick={() => patchForm({ banner_image_url: "" })}
                        >
                          Remove
                        </button>
                      ) : null}
                    </div>
                    <div className="w-full min-w-0 sm:w-auto sm:shrink-0">
                      <p className="mb-2.5 text-sm text-black">
                        Company logo
                      </p>
                      <input
                        ref={logoFileInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/svg+xml,.svg"
                        className="sr-only"
                        onChange={handleLogoFileChange}
                        disabled={logoUploading || !workspaceId}
                      />
                      <button
                        type="button"
                        disabled={logoUploading || !workspaceId}
                        onClick={() => logoFileInputRef.current?.click()}
                        className="flex h-[79px] w-full max-w-[220px] items-center gap-3 rounded-[10px] border-2 border-dashed border-[#d4d4d4] px-4 text-left text-[#8a8a8a] hover:border-[#111111] hover:text-[#111111] disabled:opacity-60"
                      >
                        {logoUploading ? (
                          <Loader2 className="h-6 w-6 shrink-0 animate-spin" />
                        ) : form.company_logo ? (
                          <img
                            src={form.company_logo}
                            alt="Company logo"
                            className="h-10 w-10 shrink-0 rounded-md object-contain"
                          />
                        ) : (
                          <ImageIcon className="h-6 w-6 shrink-0 text-[#2d2c2c]" />
                        )}
                        <span className="min-w-0 flex flex-col gap-2">
                          <span className="block text-[12px] text-black">
                            Upload logo
                          </span>
                          <span className="block text-[10px] text-black opacity-[0.4]">
                            JPG, PNG or SVG, up to 2MB
                          </span>
                        </span>
                      </button>
                      {form.company_logo ? (
                        <button
                          type="button"
                          className="mt-2 text-xs text-[#9ca3af] hover:text-[#111111]"
                          onClick={() => patchForm({ company_logo: "" })}
                        >
                          Remove
                        </button>
                      ) : null}
                    </div>

                    <div className="min-w-0 shrink-0">
                      <p className="mb-2.5 text-sm text-black">
                        Card style
                      </p>
                      <div className="flex flex-wrap items-start gap-3">
                        {ONBOARDING_CARD_STYLES.map((style) => {
                          const isSelected = selectedTemplate.id === style.id;
                          const template = resolveBusinessCardTemplate(style.id);
                          return (
                            <button
                              key={style.id}
                              type="button"
                              title={style.name}
                              onClick={() => handleSelectTemplate(template)}
                              className={`w-[78px] overflow-hidden rounded-[6px] bg-white text-left transition-all ${isSelected
                                  ? "ring-2 ring-[#111111]"
                                  : "ring-0 hover:ring-1 hover:ring-[#e5e7eb]"
                                }`}
                            >
                              <OnboardingCardStyleSvg
                                styleId={style.id}
                                fullName={form.full_name}
                                jobTitle={form.designation}
                                className="h-auto w-full"
                              />
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="w-full min-w-0 [@container(min-width:56rem)]:w-auto [@container(min-width:56rem)]:min-w-[320px] [@container(min-width:56rem)]:flex-1 [@container(min-width:56rem)]:basis-0">
                      <p className="mb-2.5 text-sm text-black">
                        Brand colors
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {BRAND_SWATCHES.map((hex) => {
                          const isActive = selectedSwatch === hex;
                          return (
                            <button
                              key={hex}
                              type="button"
                              title={hex}
                              onClick={() => {
                                setUserPickedBrandColor(true);
                                setColors(accentToCardColors(hex));
                              }}
                              className={`h-9 w-9 shrink-0 rounded-[10px] transition-all ${isActive
                                  ? "ring-2 ring-[#111111]"
                                  : "ring-0"
                                }`}
                              style={{ backgroundColor: hex }}
                            />
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              </AccordionSection>

              <AccordionSection
                title="Contact information"
                subtitle="How people can reach you after you meet."
                icon={<Phone className="h-4 w-4" />}
                open={openSections.has("contact")}
                onToggle={() => toggleSection("contact")}
              >
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <Field
                    label="Email"
                    required
                    type="email"
                    error={errors.work_email}
                    value={form.work_email}
                    onChange={(v) => patchForm({ work_email: v })}
                    placeholder="abc@gmail.com"
                    icon={<Mail className="h-4 w-4 text-black opacity-[0.4]" />}
                  />
                  <div>
                    <label className="mb-1.5 block text-sm text-black leading-[128.571%]">
                      Phone number
                    </label>
                    <div
                      className={`flex items-center rounded-[5px] border bg-white px-3 py-2.5 ${errors.phone_number
                          ? "border-red-500"
                          : "border-[#E8E8E8]"
                        }`}
                    >
                      <PhoneCountryCodeSelect
                        value={getIsoForDialCode(
                          form.phone_country_code || "+1",
                        )}
                        onValueChange={(iso2) =>
                          patchForm({
                            phone_country_code: getDialCodeForIso(iso2),
                          })
                        }
                        triggerClassName="h-auto w-auto shrink-0 justify-start gap-2 border-0 bg-transparent p-0 shadow-none ring-0 ring-offset-0 focus:ring-0 focus:ring-offset-0"
                        chevronClassName="h-3.5 w-3.5 text-[#6f6f6f] opacity-100"
                      />
                      <div className="relative ml-2 h-4 w-[0.9px] shrink-0">
                        <div className="pointer-events-none absolute left-0 top-1/2 h-10 w-[0.9px] -translate-y-1/2 bg-[#E8E8E8]" />
                      </div>
                      <input
                        type="tel"
                        value={form.phone_number}
                        onChange={(e) =>
                          patchForm({ phone_number: e.target.value })
                        }
                        placeholder="Phone number"
                        className="min-w-0 flex-1 border-0 bg-transparent pl-2.5 text-sm text-[#1a1a1a] outline-none placeholder:text-[#b0b0b0]"
                      />
                    </div>
                    {errors.phone_number ? (
                      <span className="mt-1 text-xs text-red-500">
                        {errors.phone_number}
                      </span>
                    ) : null}
                  </div>
                  <Field
                    label="Location"
                    value={form.location}
                    onChange={(v) => patchForm({ location: v })}
                    placeholder="City or region"
                    icon={<MapPin className="h-4 w-4 text-black opacity-[0.4]" />}
                  />
                  <Field
                    label="Website"
                    value={form.website}
                    onChange={(v) => patchForm({ website: v })}
                    placeholder="yourwebsite.com"
                    icon={<Link className="h-4 w-4 text-black opacity-[0.4]" />}
                  />
                </div>
              </AccordionSection>

              <LinkGroupSection
                title="Links"
                subtitle="Add your social profiles, portfolio and any link you want people to open."
                hint="Turn a link off to hide it from your card."
                icon={<Share2 className="h-4 w-4" />}
                open={openSections.has("social")}
                onToggle={() => toggleSection("social")}
                rows={rowsForGroup("social")}
                addableTypes={addableTypesForGroup("social")}
                onUrlChange={updateSocialUrl}
                onToggleEnabled={toggleSocialEnabled}
                onRemove={removeSocialRow}
                onAdd={addSocialRow}
              />

              {SHOW_MESSAGING_BUSINESS_PAYMENT_SECTIONS ? (
                <>
                  <LinkGroupSection
                    title="Messaging"
                    subtitle="WhatsApp, Telegram, Signal and more."
                    icon={<MessageCircle className="h-4 w-4" />}
                    open={openSections.has("messaging")}
                    onToggle={() => toggleSection("messaging")}
                    rows={rowsForGroup("messaging")}
                    addableTypes={addableTypesForGroup("messaging")}
                    onUrlChange={updateSocialUrl}
                    onToggleEnabled={toggleSocialEnabled}
                    onRemove={removeSocialRow}
                    onAdd={addSocialRow}
                  />

                  <LinkGroupSection
                    title="Business"
                    subtitle="Calendly, GitHub, Notion and more."
                    icon={<BriefcaseBusiness className="h-4 w-4" />}
                    open={openSections.has("business")}
                    onToggle={() => toggleSection("business")}
                    rows={rowsForGroup("business")}
                    addableTypes={addableTypesForGroup("business")}
                    onUrlChange={updateSocialUrl}
                    onToggleEnabled={toggleSocialEnabled}
                    onRemove={removeSocialRow}
                    onAdd={addSocialRow}
                  />

                  <LinkGroupSection
                    title="Payment"
                    subtitle="PayPal, Venmo and more."
                    icon={<CreditCard className="h-4 w-4" />}
                    open={openSections.has("payment")}
                    onToggle={() => toggleSection("payment")}
                    rows={rowsForGroup("payment")}
                    addableTypes={addableTypesForGroup("payment")}
                    onUrlChange={updateSocialUrl}
                    onToggleEnabled={toggleSocialEnabled}
                    onRemove={removeSocialRow}
                    onAdd={addSocialRow}
                  />
                </>
              ) : null}
            </div>

            {errors.submit ? (
              <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-600">
                {errors.submit}
              </div>
            ) : null}

            <div className="mt-6 flex justify-end">
              <button
                type="submit"
                disabled={loading}
                className="rounded-[5px] bg-[#F0734A] px-5 py-2.5 text-[12px] font-semibold text-white transition-colors hover:bg-[#E2653E] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {loading
                  ? "Saving…"
                  : isFinalStep
                    ? "Save and finish"
                    : "Save and continue"}
              </button>
            </div>
          </form>
        </div>
      </div>

      <ProfilePictureEditor
        open={avatarEditorOpen}
        imageSrc={avatarEditorImageSrc}
        onCancel={handleAvatarEditorCancel}
        onApply={handleAvatarEditorApply}
      />
    </div>
  );
}

function AccordionSection({
  title,
  subtitle,
  icon,
  open,
  onToggle,
  children,
}: {
  title: string;
  subtitle: string;
  icon: ReactNode;
  open: boolean;
  onToggle: () => void;
  children?: ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-[#0000001A] bg-white">
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center gap-3 px-4 py-3.5 text-left"
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#FFF1E8] text-[#F08A62]">
          {icon}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-base font-semibold text-black opacity-[0.8]">
            {title}
          </span>
          <span className="block text-[10px] text-black opacity-[0.6]">{subtitle}</span>
        </span>
        {open ? (
          <ChevronUp className="h-4 w-4 text-[#323232]" />
        ) : (
          <ChevronDown className="h-4 w-4 text-[#323232]" />
        )}
      </button>
      {open ? <div className="px-4 pb-5">{children}</div> : null}
    </div>
  );
}

function LinkGroupSection({
  title,
  subtitle,
  hint,
  icon,
  open,
  onToggle,
  rows,
  addableTypes,
  onUrlChange,
  onToggleEnabled,
  onRemove,
  onAdd,
}: {
  title: string;
  subtitle: string;
  hint?: string;
  icon: ReactNode;
  open: boolean;
  onToggle: () => void;
  rows: Array<{ row: OnboardingLinkRow; index: number }>;
  addableTypes: string[];
  onUrlChange: (index: number, url: string) => void;
  onToggleEnabled: (index: number, enabled: boolean) => void;
  onRemove: (index: number) => void;
  onAdd: (type: string) => void;
}) {
  return (
    <AccordionSection
      title={title}
      subtitle={subtitle}
      icon={icon}
      open={open}
      onToggle={onToggle}
    >
      <div className="flex flex-col gap-3">
        {rows.map(({ row, index }) => (
          <div key={`${row.type}-${index}`} className="flex items-center gap-2">
            <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[#1a1a1a]">
              <SocialLinkIcon type={row.type} className="h-5 w-5" />
            </div>
            <span className="w-[88px] shrink-0 text-sm text-black">
              {labelForSocialType(row.type)}
            </span>
            <div className="flex min-w-0 flex-1 items-center gap-2 rounded-[5px] border border-[#E8E8E8] bg-white px-3 py-2.5 focus-within:border-[#111111]">
              <Link className="h-4 w-4 shrink-0 text-black opacity-[0.4]" />
              <input
                type="text"
                value={row.url}
                onChange={(e) => onUrlChange(index, e.target.value)}
                placeholder={placeholderForSocialLinkInput(row.type)}
                className="min-w-0 flex-1 border-0 bg-transparent text-sm text-[#1a1a1a] outline-none placeholder:text-[#b0b0b0]"
              />
            </div>
            <Switch
              checked={row.enabled}
              onCheckedChange={(checked) => onToggleEnabled(index, checked)}
              className="data-[state=checked]:bg-[#8CBE62]"
            />
            <button
              type="button"
              className="p-1 text-red-500"
              onClick={() => onRemove(index)}
              aria-label={`Remove ${labelForSocialType(row.type)}`}
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        ))}
        {hint ? (
          <p className="text-xs text-black/45">{hint}</p>
        ) : null}
        {addableTypes.length > 0 ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="flex w-full items-center justify-center gap-2 rounded-[5px] border border-[#E8E8E8] py-3 text-sm font-medium text-[#8a8a8a] hover:border-[#111111] hover:text-[#111111]"
              >
                <Plus className="h-4 w-4" />
                Add a link
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-52">
              {addableTypes.map((type) => (
                <DropdownMenuItem key={type} onSelect={() => onAdd(type)}>
                  <SocialLinkIcon type={type} className="mr-2 h-4 w-4" />
                  {labelForSocialType(type)}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
    </AccordionSection>
  );
}

function Field({
  label,
  required,
  error,
  value,
  onChange,
  placeholder,
  type = "text",
  icon,
  trailing,
}: {
  label: string;
  required?: boolean;
  error?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: string;
  icon?: ReactNode;
  trailing?: ReactNode;
}) {
  return (
    <div data-field-error={error ? "true" : undefined}>
      <label className="mb-1.5 block text-sm leading-[128.571%] text-black">
        {label}
        {required ? <span className="text-black-500">*</span> : null}
      </label>
      <div
        className={`flex items-center gap-2 rounded-[5px] border bg-white px-3 py-2.5 ${error ? "border-red-500" : "border-[#E8E8E8]"
          }`}
      >
        {icon}
        <input
          type={type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="min-w-0 flex-1 border-0 bg-transparent text-sm text-[#1a1a1a] outline-none placeholder:text-[#b0b0b0]"
        />
        {trailing}
      </div>
      {error ? (
        <span className="mt-1 text-xs text-red-500">{error}</span>
      ) : null}
    </div>
  );
}
