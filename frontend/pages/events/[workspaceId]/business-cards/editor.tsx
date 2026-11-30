import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import useSWR from "swr";
import apiClient from "@/lib/apiClient";
import { useRouter } from "next/router";
import toast from "react-hot-toast";
import {
  ArrowLeft,
  Home,
  User,
  Link2,
  ClipboardList,
  LayoutGrid,
  Monitor,
  Send,
  Info,
} from "lucide-react";
import {
  BusinessCard,
  BusinessCardConfiguration,
  CardColors,
  LeadCaptureConfig,
} from "@/components/business-cards/types";
import {
  resolveBusinessCardTemplate,
  getNewTemplateDefaultName,
} from "@/components/business-cards/templates-config";
import {
  DEFAULT_COLORS,
  TEMPLATE_DEFAULT_COLORS,
} from "@/components/business-cards/color-palettes";
import BusinessCardPreview from "@/components/business-cards/BusinessCardPreview";
import LeadCaptureFormFields from "@/components/business-cards/LeadCaptureFormFields";
import { LeadCaptureCardOverlay } from "@/components/business-cards/PublicLeadCaptureDialog";
import TemplateSelectionTab from "@/components/business-cards/TemplateSelectionTab";
import AboutDetailsTab, {
  type AboutSampleContent,
} from "@/components/business-cards/AboutDetailsTab";
import SimpleThemeTab from "@/components/business-cards/SimpleThemeTab";
import LinksConfigurationTab from "@/components/business-cards/LinksConfigurationTab";
import {
  normalizeSocialLinkRows,
  type SocialLinkRow,
} from "@/lib/businessCardSocialLinks";
import LeadCaptureConfigTab from "@/components/business-cards/LeadCaptureConfigTab";
import FollowUpEmailPreview from "@/components/business-cards/FollowUpEmailPreview";
import ShareTab, {
  type VirtualBackgroundState,
} from "@/components/business-cards/ShareTab";
import VirtualBackgroundPreview, {
  type VbQrPreset,
} from "@/components/business-cards/VirtualBackgroundPreview";
import type { VbQrCorner } from "@/lib/virtualBackgroundDownload";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { workspacePath } from "@/lib/workspacePath";
import { usePublicSiteOrigin } from "@/lib/usePublicSiteOrigin";
import { getEffectiveShareUrl } from "@/lib/businessCardShareUrl";
import {
  VISITOR_LEAD_PREVIEW,
  type FollowUpMergePreviewContext,
} from "@/lib/connectionFollowUpPreview";
import type { LucideIcon } from "lucide-react";
import type { VirtualBackgroundConfigPersisted } from "@/components/business-cards/types";

type EditorSection =
  | "about"
  | "links"
  | "design"
  | "lead_form"
  | "lead_followup"
  | "share_background";

const EDITOR_SECTIONS: readonly EditorSection[] = [
  "about",
  "links",
  "design",
  "lead_form",
  "lead_followup",
  "share_background",
] as const;

function parseEditorSection(value: unknown): EditorSection | null {
  const raw = Array.isArray(value) ? value[0] : value;
  if (typeof raw !== "string" || !raw) return null;
  return (EDITOR_SECTIONS as readonly string[]).includes(raw)
    ? (raw as EditorSection)
    : null;
}

const DUMMY_DATA: BusinessCard = {
  full_name: "Alex Rivera",
  designation: "Senior Product Designer",
  company_name: "Mathiverse Corp",
  company_logo: "",
  location: "",
  bio: "Designing thoughtful product experiences for teams.",
  phone_country_code: "",
  phone_number: "",
  work_email: "",
  website: "",
  address: "",
  social_links: [],
  avatar_url: "",
};

function sampleFromDummy(): AboutSampleContent {
  return {
    full_name: DUMMY_DATA.full_name,
    designation: DUMMY_DATA.designation,
    company_name: DUMMY_DATA.company_name,
    bio: DUMMY_DATA.bio || "",
  };
}

const DEFAULT_VB_CONFIG: VirtualBackgroundConfigPersisted = {
  qr_scale: 0.14,
  qr_position: "top-right",
  show_qr: true,
  show_center_logo: false,
  qr_preset: "black",
};

function applyVbConfigToState(
  v: VirtualBackgroundConfigPersisted | null | undefined,
  setters: {
    setVbQrScale: (n: number) => void;
    setVbQrPosition: (c: VbQrCorner) => void;
    setVbShowQr: (b: boolean) => void;
    setVbShowCenterLogo: (b: boolean) => void;
    setVbQrPreset: (p: VbQrPreset) => void;
  },
) {
  const base = { ...DEFAULT_VB_CONFIG, ...(v || {}) };
  setters.setVbQrScale(
    typeof base.qr_scale === "number" && base.qr_scale > 0
      ? base.qr_scale
      : DEFAULT_VB_CONFIG.qr_scale!,
  );
  const pos = base.qr_position;
  if (
    pos === "top-left" ||
    pos === "top-right" ||
    pos === "bottom-left" ||
    pos === "bottom-right"
  ) {
    setters.setVbQrPosition(pos);
  } else {
    setters.setVbQrPosition(DEFAULT_VB_CONFIG.qr_position!);
  }
  setters.setVbShowQr(base.show_qr !== false);
  setters.setVbShowCenterLogo(!!base.show_center_logo);
  const preset = base.qr_preset;
  if (preset === "white" || preset === "brand" || preset === "black") {
    setters.setVbQrPreset(preset);
  } else {
    setters.setVbQrPreset("black");
  }
}

const DEFAULT_LEAD_CAPTURE: LeadCaptureConfig = {
  enabled: false,
  form_first: false,
  header: { title: "" },
  cta_label: "Connect",
  disclaimer: "",
  follow_up_email_enabled: true,
  fields: [
    { id: "name", type: "text", label: "Full name", required: true },
    { id: "email", type: "email", label: "Work email", required: true },
  ],
};

function TemplateEditorPage() {
  const router = useRouter();
  const { data: userProfile } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = userProfile?.active_workspace?.id;

  const {
    data: workspaceCards,
    mutate: mutateWorkspaceCards,
  } = useSWR<BusinessCard[]>(
    workspaceId
      ? `/v1/users/workspaces/${workspaceId}/business-cards/batch/`
      : null,
    (url) => apiClient.get(url) as Promise<BusinessCard[]>,
  );

  /** Signed-in member’s saved card in this workspace (link, slug, follow-up preview). */
  const myPublicCard = useMemo(() => {
    const uid = userProfile?.id;
    if (!workspaceCards?.length || !uid) return undefined;
    return workspaceCards.find(
      (c) => c.user != null && String(c.user) === String(uid),
    );
  }, [workspaceCards, userProfile?.id]);
  const myPublicCardId = myPublicCard?.id;

  const publicOrigin = usePublicSiteOrigin();
  const effectiveShareUrl = useMemo(
    () =>
      getEffectiveShareUrl({
        cardId: myPublicCardId,
        publicSlug: myPublicCard?.public_slug,
        workspaceId: workspaceId ?? null,
        publicOrigin,
        shareUrlOverride: null,
      }),
    [myPublicCardId, myPublicCard?.public_slug, workspaceId, publicOrigin],
  );

  const [vbCustomBgSrc, setVbCustomBgSrcRaw] = useState<string | null>(null);
  const [vbCustomBgFile, setVbCustomBgFile] = useState<File | null>(null);
  const setVbCustomBgSrc = useCallback((v: string | null) => {
    setVbCustomBgSrcRaw(v);
    if (v == null) setVbCustomBgFile(null);
  }, []);
  const [vbQrPreset, setVbQrPreset] = useState<VbQrPreset>("black");
  const [vbShowQr, setVbShowQr] = useState(true);
  const [vbQrScale, setVbQrScale] = useState(0.14);
  const [vbQrPosition, setVbQrPosition] =
    useState<VbQrCorner>("top-right");
  const [vbShowCenterLogo, setVbShowCenterLogo] = useState(false);

  const virtualBackgroundState: VirtualBackgroundState = {
    customBgDataUrl: vbCustomBgSrc,
    onCustomBgDataUrlChange: setVbCustomBgSrc,
    customBgFile: vbCustomBgFile,
    onCustomBgFileChange: setVbCustomBgFile,
    qrPreset: vbQrPreset,
    onQrPresetChange: setVbQrPreset,
    showQr: vbShowQr,
    onShowQrChange: setVbShowQr,
    qrScale: vbQrScale,
    onQrScaleChange: setVbQrScale,
    qrPosition: vbQrPosition,
    onQrPositionChange: setVbQrPosition,
    showCenterLogo: vbShowCenterLogo,
    onShowCenterLogoChange: setVbShowCenterLogo,
  };

  const templateId = useMemo(() => {
    if (!router.isReady) return undefined;
    const raw = router.query.id;
    if (typeof raw === "string" && raw.length > 0) return raw;
    if (Array.isArray(raw) && raw[0]) return raw[0];
    return undefined;
  }, [router.isReady, router.query.id]);

  const { data: templates, mutate } = useSWR(
    workspaceId
      ? `/v1/users/workspaces/${workspaceId}/business-card-templates/`
      : null,
    (url) => apiClient.get(url) as Promise<BusinessCardConfiguration[]>,
  );

  const existingTemplate = useMemo(() => {
    if (!templateId || !templates?.length) return undefined;
    return templates.find((t) => t.id === templateId);
  }, [templateId, templates]);

  const [activeSection, setActiveSection] = useState<EditorSection>("about");

  // Templates are managed from Brand Kit → Business cards; return there.
  const backPath = "/business-card";

  // Deep-link: /business-cards/editor?id=…&section=lead_form
  useEffect(() => {
    if (!router.isReady) return;
    const fromQuery = parseEditorSection(router.query.section);
    if (fromQuery) {
      setActiveSection(fromQuery);
    }
  }, [router.isReady, router.query.section]);
  const [name, setName] = useState("Default Template");
  const [selectedLayoutId, setSelectedLayoutId] = useState("template-15");
  const [selectedColors, setSelectedColors] =
    useState<CardColors>(DEFAULT_COLORS);
  const [enabledFields, setEnabledFields] = useState<string[]>([
    "full_name",
    "designation",
    "company_name",
    "location",
    "bio",
    "phone_number",
    "work_email",
    "website",
    "address",
    "social_links",
  ]);
  const [requiredFields, setRequiredFields] = useState<string[]>([
    "full_name",
    "work_email",
  ]);
  const [submitting, setSubmitting] = useState(false);
  const [setAsDefault, setSetAsDefault] = useState(false);
  const [membersCanSelfAssign, setMembersCanSelfAssign] = useState(false);
  const [bannerUrl, setBannerUrl] = useState<string>("");
  const [bannerFile, setBannerFile] = useState<File | null>(null);
  const bannerInputRef = useRef<HTMLInputElement | null>(null);
  const bannerBlobRef = useRef<string | null>(null);
  const [companyLogoUrl, setCompanyLogoUrl] = useState("");
  const [companyLogoFile, setCompanyLogoFile] = useState<File | null>(null);
  const companyLogoBlobRef = useRef<string | null>(null);
  const companyLogoInputRef = useRef<HTMLInputElement | null>(null);
  const [badgeLogoUrl, setBadgeLogoUrl] = useState("");
  const [badgeLogoFile, setBadgeLogoFile] = useState<File | null>(null);
  const badgeLogoBlobRef = useRef<string | null>(null);
  const badgeLogoInputRef = useRef<HTMLInputElement | null>(null);
  /** Blob or saved S3 URL — shown in form + preview. */
  const [previewAvatarBlobUrl, setPreviewAvatarBlobUrl] = useState("");
  const [previewAvatarFile, setPreviewAvatarFile] = useState<File | null>(null);
  const previewAvatarBlobRef = useRef<string | null>(null);
  const previewAvatarInputRef = useRef<HTMLInputElement | null>(null);
  const editorCardPreviewRef = useRef<HTMLDivElement | null>(null);
  /** Only hydrate from `existingTemplate` when switching templates — not on SWR refetch (avoids wiping VB + custom bg). */
  const lastHydratedTemplateIdRef = useRef<string | null>(null);

  const contentAlignment = "left" as const;
  const [commonLinks, setCommonLinks] = useState<SocialLinkRow[]>([]);
  const [leadCaptureConfig, setLeadCaptureConfig] =
    useState<LeadCaptureConfig>(DEFAULT_LEAD_CAPTURE);
  const [leadPreviewOpen, setLeadPreviewOpen] = useState(false);

  const [previewSample, setPreviewSample] = useState<AboutSampleContent>(() =>
    sampleFromDummy(),
  );
  const [fieldLabels, setFieldLabels] = useState<Record<string, string>>({});

  const followUpMergeContext: FollowUpMergePreviewContext = useMemo(() => {
    const memberName =
      myPublicCard?.full_name?.trim() ||
      previewSample.full_name?.trim() ||
      "";
    const memberEmail =
      myPublicCard?.work_email?.trim() ||
      (typeof userProfile?.email === "string" ? userProfile.email.trim() : "") ||
      "";
    const company =
      previewSample.company_name?.trim() ||
      userProfile?.active_workspace?.name?.trim() ||
      "";
    const cardUrl = (effectiveShareUrl || "").trim();
    return {
      ...VISITOR_LEAD_PREVIEW,
      member_name: memberName || "—",
      member_email: memberEmail || "—",
      company_name: company || "—",
      card_url: cardUrl || "—",
    };
  }, [
    myPublicCard,
    previewSample,
    userProfile,
    effectiveShareUrl,
  ]);

  useEffect(() => {
    if (!existingTemplate) return;
    const tid = existingTemplate.id;
    if (lastHydratedTemplateIdRef.current === tid) {
      return;
    }
    lastHydratedTemplateIdRef.current = tid;
    if (bannerBlobRef.current) {
      URL.revokeObjectURL(bannerBlobRef.current);
      bannerBlobRef.current = null;
    }
    setName(existingTemplate.name);
    setSelectedLayoutId(existingTemplate.layout_id);
    const templateDefaults =
      TEMPLATE_DEFAULT_COLORS[existingTemplate.layout_id as keyof typeof TEMPLATE_DEFAULT_COLORS];
    const colors =
      existingTemplate.colors ||
      templateDefaults ||
      DEFAULT_COLORS;
    setSelectedColors(colors);
    setEnabledFields(existingTemplate.enabled_fields || []);
    setRequiredFields(existingTemplate.required_fields || []);
    setBannerUrl(existingTemplate.banner_image_url || "");
    setSetAsDefault(!!existingTemplate.is_active);
    const lc = existingTemplate.lead_capture_config as
      | LeadCaptureConfig
      | undefined;
    setLeadCaptureConfig({
      ...DEFAULT_LEAD_CAPTURE,
      ...(lc || {}),
      fields:
        lc?.fields && lc.fields.length > 0
          ? lc.fields
          : DEFAULT_LEAD_CAPTURE.fields,
    });
    setFieldLabels(
      (existingTemplate.field_labels as Record<string, string>) || {},
    );
    if (previewAvatarBlobRef.current) {
      URL.revokeObjectURL(previewAvatarBlobRef.current);
      previewAvatarBlobRef.current = null;
    }
    setPreviewAvatarBlobUrl(
      existingTemplate.sample_avatar_image_url?.trim() || "",
    );
    setPreviewAvatarFile(null);
    if (previewAvatarInputRef.current) previewAvatarInputRef.current.value = "";
    const commonRaw = normalizeSocialLinkRows(
      (existingTemplate as { common_social_links?: unknown }).common_social_links,
    );
    const legacySample = normalizeSocialLinkRows(
      existingTemplate.sample_social_links,
    );
    setCommonLinks(commonRaw.length > 0 ? commonRaw : legacySample);
    setMembersCanSelfAssign(
      !!(existingTemplate as { members_can_self_assign?: boolean })
        .members_can_self_assign,
    );
    if (companyLogoBlobRef.current) {
      URL.revokeObjectURL(companyLogoBlobRef.current);
      companyLogoBlobRef.current = null;
    }
    setCompanyLogoUrl(existingTemplate.sample_company_logo_url?.trim() || "");
    setCompanyLogoFile(null);
    if (companyLogoInputRef.current) companyLogoInputRef.current.value = "";
    if (badgeLogoBlobRef.current) {
      URL.revokeObjectURL(badgeLogoBlobRef.current);
      badgeLogoBlobRef.current = null;
    }
    setBadgeLogoUrl(existingTemplate.sample_badge_logo_url?.trim() || "");
    setBadgeLogoFile(null);
    if (badgeLogoInputRef.current) badgeLogoInputRef.current.value = "";
    setVbCustomBgFile(null);
    setVbCustomBgSrcRaw(
      existingTemplate.virtual_background_image_url?.trim() || null,
    );
    applyVbConfigToState(existingTemplate.virtual_background_config, {
      setVbQrScale,
      setVbQrPosition,
      setVbShowQr,
      setVbShowCenterLogo,
      setVbQrPreset,
    });
  }, [existingTemplate]);

  useEffect(() => {
    if (!workspaceId) return;
    if (activeSection !== "share_background") {
      return;
    }
    mutateWorkspaceCards();
  }, [activeSection, workspaceId, mutateWorkspaceCards]);

  useEffect(() => {
    if (!router.isReady) return;
    if (templateId) return;

    lastHydratedTemplateIdRef.current = null;
    setName(getNewTemplateDefaultName(templates));
    setSelectedLayoutId("template-15");
    setSelectedColors(DEFAULT_COLORS);
    setEnabledFields([
      "full_name",
      "designation",
      "company_name",
      "location",
      "bio",
      "phone_number",
      "work_email",
      "website",
      "address",
      "social_links",
    ]);
    setRequiredFields(["full_name", "work_email"]);
    if (bannerBlobRef.current) {
      URL.revokeObjectURL(bannerBlobRef.current);
      bannerBlobRef.current = null;
    }
    setBannerUrl("");
    setBannerFile(null);
    if (previewAvatarBlobRef.current) {
      URL.revokeObjectURL(previewAvatarBlobRef.current);
      previewAvatarBlobRef.current = null;
    }
    setPreviewAvatarBlobUrl("");
    setPreviewAvatarFile(null);
    if (previewAvatarInputRef.current) previewAvatarInputRef.current.value = "";
    setSetAsDefault(false);
    setCommonLinks([]);
    setLeadCaptureConfig(DEFAULT_LEAD_CAPTURE);
    setPreviewSample(sampleFromDummy());
    setFieldLabels({});
    if (companyLogoBlobRef.current) {
      URL.revokeObjectURL(companyLogoBlobRef.current);
      companyLogoBlobRef.current = null;
    }
    setCompanyLogoUrl("");
    setCompanyLogoFile(null);
    if (companyLogoInputRef.current) companyLogoInputRef.current.value = "";
    if (badgeLogoBlobRef.current) {
      URL.revokeObjectURL(badgeLogoBlobRef.current);
      badgeLogoBlobRef.current = null;
    }
    setBadgeLogoUrl("");
    setBadgeLogoFile(null);
    if (badgeLogoInputRef.current) badgeLogoInputRef.current.value = "";
    setVbCustomBgSrc(null);
    applyVbConfigToState(null, {
      setVbQrScale,
      setVbQrPosition,
      setVbShowQr,
      setVbShowCenterLogo,
      setVbQrPreset,
    });
  }, [router.isReady, templateId, templates]);

  useEffect(() => {
    return () => {
      if (previewAvatarBlobRef.current) {
        URL.revokeObjectURL(previewAvatarBlobRef.current);
        previewAvatarBlobRef.current = null;
      }
      if (bannerBlobRef.current) {
        URL.revokeObjectURL(bannerBlobRef.current);
        bannerBlobRef.current = null;
      }
      if (companyLogoBlobRef.current) {
        URL.revokeObjectURL(companyLogoBlobRef.current);
        companyLogoBlobRef.current = null;
      }
      if (badgeLogoBlobRef.current) {
        URL.revokeObjectURL(badgeLogoBlobRef.current);
        badgeLogoBlobRef.current = null;
      }
    };
  }, []);

  const handleSubmit = async () => {
    if (!workspaceId) return;
    setSubmitting(true);

    let finalBannerUrl = bannerUrl;
    let finalSampleAvatarUrl = previewAvatarBlobUrl;
    let finalCompanyLogoUrl = companyLogoUrl;
    let finalBadgeLogoUrl = badgeLogoUrl;
    let finalVbImageUrl: string | null = null;

    if (bannerFile) {
      try {
        const presigned = await apiClient.post(
          `/v1/${workspaceId}/attachments/presigned-url/`,
          {
            workspaceId,
            fileName: bannerFile.name,
            fileType: bannerFile.type,
            groupId: "business-card-banners",
          },
        );

        const uploadUrl = presigned.url as string;
        const publicUrl = presigned.publicUrl as string;

        const uploadResponse = await fetch(uploadUrl, {
          method: "PUT",
          headers: { "Content-Type": bannerFile.type },
          body: bannerFile,
        });

        if (!uploadResponse.ok) {
          throw new Error("Failed to upload banner image to S3.");
        }

        finalBannerUrl = publicUrl;
      } catch (error: any) {
        console.error("Failed to upload banner image", error);
        toast.error(error.message || "Failed to upload banner image");
        setSubmitting(false);
        return;
      }
    }

    if (previewAvatarFile) {
      try {
        const presigned = await apiClient.post(
          `/v1/${workspaceId}/attachments/presigned-url/`,
          {
            workspaceId,
            fileName: previewAvatarFile.name,
            fileType: previewAvatarFile.type,
            groupId: "business-card-template-samples",
          },
        );

        const uploadUrl = presigned.url as string;
        const publicUrl = presigned.publicUrl as string;

        const uploadResponse = await fetch(uploadUrl, {
          method: "PUT",
          headers: { "Content-Type": previewAvatarFile.type },
          body: previewAvatarFile,
        });

        if (!uploadResponse.ok) {
          throw new Error("Failed to upload profile preview image to S3.");
        }

        finalSampleAvatarUrl = publicUrl;
      } catch (error: any) {
        console.error("Failed to upload profile preview image", error);
        toast.error(error.message || "Failed to upload profile preview image");
        setSubmitting(false);
        return;
      }
    }

    if (companyLogoFile) {
      try {
        const presigned = await apiClient.post(
          `/v1/${workspaceId}/attachments/presigned-url/`,
          {
            workspaceId,
            fileName: companyLogoFile.name,
            fileType: companyLogoFile.type,
            groupId: "business-card-template-samples",
          },
        );

        const uploadUrl = presigned.url as string;
        const publicUrl = presigned.publicUrl as string;

        const uploadResponse = await fetch(uploadUrl, {
          method: "PUT",
          headers: { "Content-Type": companyLogoFile.type },
          body: companyLogoFile,
        });

        if (!uploadResponse.ok) {
          throw new Error("Failed to upload company logo to S3.");
        }

        finalCompanyLogoUrl = publicUrl;
      } catch (error: any) {
        console.error("Failed to upload company logo", error);
        toast.error(error.message || "Failed to upload company logo");
        setSubmitting(false);
        return;
      }
    }

    if (badgeLogoFile) {
      try {
        const presigned = await apiClient.post(
          `/v1/${workspaceId}/attachments/presigned-url/`,
          {
            workspaceId,
            fileName: badgeLogoFile.name,
            fileType: badgeLogoFile.type,
            groupId: "business-card-template-samples",
          },
        );

        const uploadUrl = presigned.url as string;
        const publicUrl = presigned.publicUrl as string;

        const uploadResponse = await fetch(uploadUrl, {
          method: "PUT",
          headers: { "Content-Type": badgeLogoFile.type },
          body: badgeLogoFile,
        });

        if (!uploadResponse.ok) {
          throw new Error("Failed to upload avatar badge logo to S3.");
        }

        finalBadgeLogoUrl = publicUrl;
      } catch (error: any) {
        console.error("Failed to upload badge logo", error);
        toast.error(error.message || "Failed to upload avatar badge logo");
        setSubmitting(false);
        return;
      }
    }

    if (vbCustomBgFile) {
      try {
        const presigned = await apiClient.post(
          `/v1/${workspaceId}/attachments/presigned-url/`,
          {
            workspaceId,
            fileName: vbCustomBgFile.name,
            fileType: vbCustomBgFile.type,
            groupId: "business-card-template-samples",
          },
        );

        const uploadUrl = presigned.url as string;
        const publicUrl = presigned.publicUrl as string;

        const uploadResponse = await fetch(uploadUrl, {
          method: "PUT",
          headers: { "Content-Type": vbCustomBgFile.type },
          body: vbCustomBgFile,
        });

        if (!uploadResponse.ok) {
          throw new Error("Failed to upload virtual background image to S3.");
        }

        finalVbImageUrl = publicUrl;
      } catch (error: any) {
        console.error("Failed to upload virtual background image", error);
        toast.error(
          error.message || "Failed to upload virtual background image",
        );
        setSubmitting(false);
        return;
      }
    } else {
      const s = vbCustomBgSrc?.trim() || "";
      if (s && /^https?:\/\//i.test(s)) {
        finalVbImageUrl = s;
      }
    }

    const virtual_background_config: VirtualBackgroundConfigPersisted = {
      qr_scale: vbQrScale,
      qr_position: vbQrPosition,
      show_qr: vbShowQr,
      show_center_logo: vbShowCenterLogo,
      qr_preset: vbQrPreset,
    };

    const payload = {
      name,
      layout_id: selectedLayoutId,
      colors: selectedColors,
      enabled_fields: enabledFields,
      required_fields: requiredFields,
      field_labels: Object.fromEntries(
        Object.entries(fieldLabels).filter(
          ([, v]) => v != null && String(v).trim() !== "",
        ),
      ),
      banner_image_url: finalBannerUrl || null,
      sample_avatar_image_url: finalSampleAvatarUrl?.trim() || null,
      sample_company_logo_url: finalCompanyLogoUrl?.trim() || null,
      sample_badge_logo_url: finalBadgeLogoUrl?.trim() || null,
      virtual_background_image_url: finalVbImageUrl,
      virtual_background_config,
      sample_social_links: [],
      common_social_links: commonLinks.map((l) => ({
        type: l.type || "other",
        url: (l.url || "").trim(),
        required: !!l.required,
      })),
      members_can_self_assign: membersCanSelfAssign,
      is_active: setAsDefault,
      content_alignment: contentAlignment,
      lead_capture_config: leadCaptureConfig,
    };

    try {
      if (templateId) {
        await apiClient.patch(
          `/v1/users/workspaces/${workspaceId}/business-card-templates/${templateId}/`,
          payload,
        );
        toast.success("Template updated successfully");
      } else {
        await apiClient.post(
          `/v1/users/workspaces/${workspaceId}/business-card-templates/`,
          payload,
        );
        toast.success("Template created successfully");
      }
      mutate();
      await mutateWorkspaceCards();
      if (workspaceId) {
        router.push(workspacePath(workspaceId, backPath));
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to save template");
    } finally {
      setSubmitting(false);
      setBannerFile(null);
      setPreviewAvatarFile(null);
      setCompanyLogoFile(null);
      setBadgeLogoFile(null);
      setVbCustomBgFile(null);
    }
  };

  const handleBannerChange: React.ChangeEventHandler<HTMLInputElement> = async (
    e,
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      toast.error("Please select an image file for the banner.");
      return;
    }

    if (bannerBlobRef.current) {
      URL.revokeObjectURL(bannerBlobRef.current);
      bannerBlobRef.current = null;
    }
    const url = URL.createObjectURL(file);
    bannerBlobRef.current = url;
    setBannerFile(file);
    setBannerUrl(url);
  };

  const handlePreviewAvatarChange: React.ChangeEventHandler<
    HTMLInputElement
  > = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Please select an image file for the profile photo.");
      return;
    }
    if (previewAvatarBlobRef.current) {
      URL.revokeObjectURL(previewAvatarBlobRef.current);
      previewAvatarBlobRef.current = null;
    }
    const url = URL.createObjectURL(file);
    previewAvatarBlobRef.current = url;
    setPreviewAvatarFile(file);
    setPreviewAvatarBlobUrl(url);
  };

  const handleCompanyLogoChange: React.ChangeEventHandler<
    HTMLInputElement
  > = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Please select an image file for the company logo.");
      return;
    }
    if (companyLogoBlobRef.current) {
      URL.revokeObjectURL(companyLogoBlobRef.current);
      companyLogoBlobRef.current = null;
    }
    const url = URL.createObjectURL(file);
    companyLogoBlobRef.current = url;
    setCompanyLogoFile(file);
    setCompanyLogoUrl(url);
  };

  const clearCompanyLogo = () => {
    if (companyLogoBlobRef.current) {
      URL.revokeObjectURL(companyLogoBlobRef.current);
      companyLogoBlobRef.current = null;
    }
    setCompanyLogoUrl("");
    setCompanyLogoFile(null);
    if (companyLogoInputRef.current) companyLogoInputRef.current.value = "";
  };

  const handleBadgeLogoChange: React.ChangeEventHandler<HTMLInputElement> = (
    e,
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Please select an image file for the badge logo.");
      return;
    }
    if (badgeLogoBlobRef.current) {
      URL.revokeObjectURL(badgeLogoBlobRef.current);
      badgeLogoBlobRef.current = null;
    }
    const url = URL.createObjectURL(file);
    badgeLogoBlobRef.current = url;
    setBadgeLogoFile(file);
    setBadgeLogoUrl(url);
  };

  const clearBadgeLogo = () => {
    if (badgeLogoBlobRef.current) {
      URL.revokeObjectURL(badgeLogoBlobRef.current);
      badgeLogoBlobRef.current = null;
    }
    setBadgeLogoUrl("");
    setBadgeLogoFile(null);
    if (badgeLogoInputRef.current) badgeLogoInputRef.current.value = "";
  };

  const clearPreviewAvatar = () => {
    if (previewAvatarBlobRef.current) {
      URL.revokeObjectURL(previewAvatarBlobRef.current);
      previewAvatarBlobRef.current = null;
    }
    setPreviewAvatarBlobUrl("");
    setPreviewAvatarFile(null);
    if (previewAvatarInputRef.current) previewAvatarInputRef.current.value = "";
  };

  const currentLayout = resolveBusinessCardTemplate(selectedLayoutId);

  /** Preview card: About sample + template org links only (`common_social_links`). */
  const previewForm: BusinessCard = useMemo(() => {
    return {
      ...DUMMY_DATA,
      ...previewSample,
      ...(myPublicCard
        ? {
          id: myPublicCard.id,
          public_slug: myPublicCard.public_slug,
          public_url: myPublicCard.public_url,
        }
        : {}),
      company_logo:
        (companyLogoUrl && companyLogoUrl.trim()) ||
        userProfile?.active_workspace?.logo_url ||
        DUMMY_DATA.company_logo,
      company_badge_logo: (badgeLogoUrl && badgeLogoUrl.trim()) || "",
      phone_country_code: "",
      phone_number: "",
      work_email: "",
      website: "",
      address: "",
      location: "",
      social_links: commonLinks,
      content_alignment: contentAlignment,
      avatar_url: previewAvatarBlobUrl || DUMMY_DATA.avatar_url,
      lead_capture: leadCaptureConfig,
    };
  }, [
    previewSample,
    myPublicCard,
    companyLogoUrl,
    badgeLogoUrl,
    userProfile?.active_workspace?.logo_url,
    commonLinks,
    contentAlignment,
    previewAvatarBlobUrl,
    leadCaptureConfig,
  ]);

  const sidebarNavButton = (id: EditorSection, label: string, Icon: LucideIcon) => (
    <button
      type="button"
      onClick={() => setActiveSection(id)}
      className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors ${
        activeSection === id
          ? "bg-primary text-primary-foreground"
          : "text-gray-700 hover:bg-gray-100"
      }`}
    >
      <Icon className="h-4 w-4 shrink-0 opacity-90" />
      <span className="leading-snug">{label}</span>
    </button>
  );

  const sidebarSectionLabel = (text: string) => (
    <p className="mb-1.5 px-3 text-[10px] font-semibold uppercase tracking-wider text-gray-400">
      {text}
    </p>
  );

  const renderSectionContent = () => {
    switch (activeSection) {
      case "about":
        return (
          <>
            <div className="border-b border-gray-200 px-6 py-5">
              <h3 className="text-sm font-semibold text-gray-900">
                Profile photo (preview)
              </h3>
              <div className="mt-3 flex flex-col gap-3">
                {previewAvatarBlobUrl ? (
                  <div className="relative inline-flex">
                    <img
                      src={previewAvatarBlobUrl}
                      alt=""
                      className="h-16 w-16 rounded-full border border-gray-200 object-cover"
                    />
                    <button
                      type="button"
                      onClick={clearPreviewAvatar}
                      className="absolute -right-1 -top-1 rounded-full bg-white px-2 py-0.5 text-[10px] text-gray-700 shadow-sm ring-1 ring-gray-200 hover:bg-gray-50"
                    >
                      Remove
                    </button>
                  </div>
                ) : null}
                <input
                  ref={previewAvatarInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handlePreviewAvatarChange}
                  className="hidden"
                />
                <button
                  onClick={() => previewAvatarInputRef.current?.click()}
                  className="w-[90px] text-xs text-primary font-medium bg-primary/10 hover:bg-primary/15 px-3 py-1.5 rounded-md"
                >
                  Choose File
                </button>
              </div>
            </div>

            <div className="border-b border-gray-200 px-6 py-5">
              <h3 className="text-sm font-semibold text-gray-900">
                Banner image
              </h3>
              <div className="mt-3 flex flex-col gap-3">
                {bannerUrl && (
                  <div className="relative">
                    <img
                      src={bannerUrl}
                      alt="Banner preview"
                      className="h-16 w-full rounded-md border border-gray-200 object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (bannerBlobRef.current) {
                          URL.revokeObjectURL(bannerBlobRef.current);
                          bannerBlobRef.current = null;
                        }
                        setBannerUrl("");
                        setBannerFile(null);
                        if (bannerInputRef.current) {
                          bannerInputRef.current.value = "";
                        }
                      }}
                      className="absolute right-2 top-2 rounded bg-white/80 px-2 py-0.5 text-xs text-gray-700 shadow-sm hover:bg-white"
                    >
                      Remove
                    </button>
                  </div>
                )}
                <input
                  ref={bannerInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleBannerChange}
                  disabled={submitting || !workspaceId}
                  className="hidden"
                />
                <button
                  onClick={() => bannerInputRef.current?.click()}
                  className="w-[90px] text-xs text-primary font-medium bg-primary/10 hover:bg-primary/15 px-3 py-1.5 rounded-md"
                >
                  Choose File
                </button>
              </div>
            </div>

            <div className="border-b border-gray-200 px-6 py-5">
              <h3 className="text-sm font-semibold text-gray-900">
                Company logos (preview)
              </h3>
              <div className="mt-3 grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-2">
                  <p className="text-[11px] font-medium text-gray-600">
                    Cover logo
                  </p>
                  {companyLogoUrl ? (
                    <div className="relative inline-flex">
                      <img
                        src={companyLogoUrl}
                        alt=""
                        className="h-14 max-w-[140px] rounded border border-gray-200 bg-white object-contain p-1"
                      />
                      <button
                        type="button"
                        onClick={clearCompanyLogo}
                        className="absolute -right-1 -top-1 rounded-full bg-white px-2 py-0.5 text-[10px] text-gray-700 shadow-sm ring-1 ring-gray-200 hover:bg-gray-50"
                      >
                        Remove
                      </button>
                    </div>
                  ) : null}
                  <input
                    ref={companyLogoInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleCompanyLogoChange}
                    disabled={submitting || !workspaceId}
                    className="hidden"
                  />
                  <button
                    onClick={() => companyLogoInputRef.current?.click()}
                    className="w-[90px] text-xs text-primary font-medium bg-primary/10 hover:bg-primary/15 px-3 py-1.5 rounded-md"
                  >
                    Choose File
                  </button>
                </div>
                <div className="flex flex-col gap-2">
                  <p className="text-[11px] font-medium text-gray-600">
                    Avatar badge logo
                  </p>
                  {badgeLogoUrl ? (
                    <div className="relative inline-flex">
                      <img
                        src={badgeLogoUrl}
                        alt=""
                        className="h-14 w-14 rounded-full border border-gray-200 bg-white object-contain p-1"
                      />
                      <button
                        type="button"
                        onClick={clearBadgeLogo}
                        className="absolute -right-1 -top-1 rounded-full bg-white px-2 py-0.5 text-[10px] text-gray-700 shadow-sm ring-1 ring-gray-200 hover:bg-gray-50"
                      >
                        Remove
                      </button>
                    </div>
                  ) : null}
                  <input
                    ref={badgeLogoInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleBadgeLogoChange}
                    disabled={submitting || !workspaceId}
                    className="hidden"
                  />
                  <button
                    onClick={() => badgeLogoInputRef.current?.click()}
                    className="w-[90px] text-xs text-primary font-medium bg-primary/10 hover:bg-primary/15 px-3 py-1.5 rounded-md"
                  >
                    Choose File
                  </button>
                </div>
              </div>
            </div>

            <AboutDetailsTab
              sample={previewSample}
              onSampleChange={(patch) =>
                setPreviewSample((s) => ({ ...s, ...patch }))
              }
            />
          </>
        );
      case "design":
        return (
          <>
            <SimpleThemeTab
              selectedColors={selectedColors}
              onColorsChange={setSelectedColors}
            />
            <TemplateSelectionTab
              selectedTemplate={currentLayout}
              selectedColors={selectedColors}
              workspaceLogoUrl={userProfile?.active_workspace?.logo_url}
              onSelectTemplate={(t) => {
                setSelectedLayoutId(t.id);
                const templateDefaults =
                  TEMPLATE_DEFAULT_COLORS[t.id as keyof typeof TEMPLATE_DEFAULT_COLORS];
                if (templateDefaults) {
                  setSelectedColors(templateDefaults);
                }
              }}
            />
          </>
        );
      case "links":
        return (
          <div className="flex flex-col gap-3 p-4">
            <div>
              <h3 className="mb-4 text-sm font-semibold text-gray-900">
                Links for this template
              </h3>
              <LinksConfigurationTab
                links={commonLinks}
                onChange={setCommonLinks}
              />
            </div>
          </div>
        );
      case "lead_form":
        return (
          <LeadCaptureConfigTab
            variant="form"
            value={leadCaptureConfig}
            onChange={setLeadCaptureConfig}
          />
        );
      case "lead_followup":
        return (
          <LeadCaptureConfigTab
            variant="followup"
            value={leadCaptureConfig}
            onChange={setLeadCaptureConfig}
            workspaceId={workspaceId}
          />
        );
      case "share_background":
        return (
          <ShareTab
            form={previewForm}
            workspaceId={workspaceId}
            workspaceSlug={userProfile?.active_workspace?.slug}
            subdomainEnabled={
              userProfile?.active_workspace?.subdomain_enabled !== false
            }
            workspaceLogoUrl={userProfile?.active_workspace?.logo_url}
            template={currentLayout}
            colors={selectedColors}
            bannerImageUrl={bannerUrl}
            forcedPanel="background"
            hideInlinePreview
            virtualBackground={virtualBackgroundState}
            onWorkspaceCardsMutate={mutateWorkspaceCards}
          />
        );
      default:
        return null;
    }
  };

  return (
    <>
      <div className="fixed inset-0 z-40 flex h-[100dvh] flex-col overflow-hidden bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 bg-white px-4 py-3 sm:px-6">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <button
              type="button"
              onClick={() =>
                workspaceId &&
                router.push(workspacePath(workspaceId, backPath))
              }
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gray-100 text-gray-600 hover:bg-gray-200"
              aria-label="Back to business cards"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <div className="flex min-w-0 max-w-full items-center gap-2">
              <Home className="h-4 w-4 shrink-0 text-gray-400" aria-hidden />
              <span className="shrink-0 text-gray-400">/</span>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="min-w-0 w-full max-w-[240px] rounded-lg border border-transparent bg-gray-50 dark:bg-transparent px-3 py-2 text-base font-semibold text-gray-900 shadow-sm transition-colors placeholder:font-normal placeholder:text-gray-400 hover:border-gray-200 focus:border-primary focus:bg-white focus:outline-none focus:ring-1 focus:ring-primary sm:max-w-[280px]"
                placeholder="Template name"
                aria-label="Template name"
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 sm:shrink-0">
            <TooltipProvider delayDuration={200}>
              <label className="flex max-w-[min(100%,240px)] cursor-pointer gap-2.5 text-sm text-gray-700 sm:max-w-[220px]">
                <input
                  type="checkbox"
                  checked={setAsDefault}
                  onChange={(e) => setSetAsDefault(e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 rounded border-gray-300 text-primary focus:ring-primary"
                />
                <span className="min-w-0 leading-snug">
                  <span className="inline-flex items-center gap-1 font-medium">
                    Set as workspace default
                    {!templateId ? (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                            }}
                            className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-gray-400 hover:text-gray-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                            aria-label="About workspace default"
                          >
                            <Info className="h-3.5 w-3.5" />
                          </button>
                        </TooltipTrigger>
                        <TooltipContent side="bottom" className="max-w-[240px] text-xs">
                          Leave off to add a template without changing the current
                          default.
                        </TooltipContent>
                      </Tooltip>
                    ) : null}
                  </span>
                </span>
              </label>
            </TooltipProvider>
            <label
              className="flex max-w-[min(100%,260px)] cursor-pointer gap-2.5 text-sm text-gray-700 sm:max-w-[240px]"
              title="Let members pick this template for their own card"
            >
              <input
                type="checkbox"
                checked={membersCanSelfAssign}
                onChange={(e) => setMembersCanSelfAssign(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 rounded border-gray-300 text-primary focus:ring-primary"
              />
              <span className="min-w-0 leading-snug">
                <span className="font-medium">Members can self-assign</span>
                {/* <span className="mt-0.5 block text-xs font-normal text-gray-500">
                Allow non-admins to switch their card to this template.
              </span> */}
              </span>
            </label>
            <button
              onClick={handleSubmit}
              disabled={submitting}
              className="rounded-lg bg-primary px-6 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
            >
              {submitting ? "Saving..." : "Save Template"}
            </button>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 w-full overflow-hidden">
          <div className="flex shrink-0 w-[220px] flex-col overflow-y-auto border-r border-gray-200 bg-white px-2 py-3">
            <div className="flex flex-col gap-0.5">
              {sidebarSectionLabel("Content")}
              {sidebarNavButton("about", "About", User)}
              {sidebarNavButton("links", "Links", Link2)}
              {sidebarNavButton("design", "Layout & colors", LayoutGrid)}
            </div>
            <div className="mt-3 flex flex-col gap-0.5">
              {sidebarSectionLabel("Lead capture")}
              {sidebarNavButton("lead_form", "Lead capture form", ClipboardList)}
              {sidebarNavButton("lead_followup", "Follow-up email", Send)}
            </div>
            <div className="mt-3 flex flex-col gap-0.5">
              {sidebarSectionLabel("Sharing")}
              {sidebarNavButton("share_background", "Virtual background", Monitor)}
            </div>
          </div>

          <div className="w-[min(100%,480px)] shrink-0 overflow-y-auto border-r border-gray-200 bg-white">
            {renderSectionContent()}
          </div>

          {/* items-start: avoid items-center clipping the top of a tall card in a short viewport */}
          <div className="flex min-h-0 flex-1 items-start justify-center overflow-y-auto overflow-x-hidden bg-[#ececee] dark:bg-background px-4 pb-16 pt-10 sm:px-8 sm:pb-20 sm:pt-14 md:pt-16">
            <div
              ref={
                activeSection === "share_background" ||
                  activeSection === "lead_followup"
                  ? undefined
                  : editorCardPreviewRef
              }
              className="flex w-full min-w-0 max-w-full shrink-0 flex-col items-center pb-6 pt-2 sm:pb-10 sm:pt-4"
            >
              {activeSection === "share_background" ? (
                <div className="w-full max-w-[960px] px-1 sm:px-2">
                  <p className="mb-3 text-center text-xs text-gray-500">
                    Virtual background (16:9) — matches the downloadable Zoom /
                    Teams image
                  </p>
                  <VirtualBackgroundPreview
                    cardUrl={effectiveShareUrl}
                    colors={selectedColors}
                    customBgDataUrl={vbCustomBgSrc}
                    qrPreset={vbQrPreset}
                    showQr={vbShowQr}
                    qrScale={vbQrScale}
                    qrPosition={vbQrPosition}
                    showCenterLogo={vbShowCenterLogo}
                    logoUrl={
                      (companyLogoUrl && companyLogoUrl.trim()) ||
                      userProfile?.active_workspace?.logo_url
                    }
                    className="w-full shadow-lg"
                  />
                </div>
              ) : activeSection === "lead_followup" ? (
                <div className="w-full max-w-[440px] px-1 sm:px-2">
                  <p className="mb-3 text-center text-xs text-gray-500">
                    Email preview (sample merge tags) — matches what the lead
                    receives
                  </p>
                  <FollowUpEmailPreview
                    leadCaptureConfig={leadCaptureConfig}
                    mergeContext={followUpMergeContext}
                  />
                </div>
              ) : (
                <div className="relative w-full max-w-[400px]">
                  <BusinessCardPreview
                    form={previewForm}
                    template={currentLayout}
                    colors={selectedColors}
                    bannerImageUrl={bannerUrl}
                    id="preview"
                    canvasOnly
                    includeEmptySocialLinks
                    onLeadCapture={() => setLeadPreviewOpen(true)}
                  />
                  <LeadCaptureCardOverlay
                    open={leadPreviewOpen}
                    onOpenChange={setLeadPreviewOpen}
                  >
                    <div className="flex min-h-0 w-full flex-1 flex-col">
                      <div className="shrink-0 border-b border-gray-100 px-4 pb-3 pr-12 pt-4">
                        <h2 className="text-lg font-semibold leading-tight text-gray-900">
                          {leadCaptureConfig.header?.title || "Lead capture"}
                        </h2>
                      </div>
                      <div className="flex flex-col overflow-hidden">
                        <div className="max-h-[min(48vh,320px)] overflow-y-auto overflow-x-hidden px-4 py-3 sm:max-h-[min(52vh,400px)]">
                          {(leadCaptureConfig.fields || []).length === 0 ? (
                            <p className="text-sm text-amber-800">
                              Add fields in the Lead capture tab (or turn lead capture on
                              and save).
                            </p>
                          ) : (
                            <LeadCaptureFormFields
                              fields={leadCaptureConfig.fields || []}
                              values={{}}
                              onChange={() => { }}
                              disabled
                            />
                          )}
                        </div>
                        <div className="shrink-0 border-t border-gray-100 px-4 pb-4 pt-3">
                          <button
                            type="button"
                            disabled
                            title="Shown for layout preview; works on the public /bc/… page"
                            className="w-full cursor-not-allowed rounded-xl px-4 py-3.5 text-base font-semibold text-white opacity-80"
                            style={{
                              backgroundColor: selectedColors.primary,
                            }}
                          >
                            {leadCaptureConfig.cta_label || "Connect"}
                          </button>
                          {(leadCaptureConfig.disclaimer ?? "").trim() ? (
                            <p className="mt-3 text-center text-[10px] leading-relaxed text-gray-500">
                              {(leadCaptureConfig.disclaimer ?? "").trim()}
                            </p>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  </LeadCaptureCardOverlay>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

export default TemplateEditorPage;

TemplateEditorPage.getLayout = (page: React.ReactNode) => page;
