// event-management/frontend/components/business-cards/CreateCardModal.tsx
import { useState, useEffect, useRef, useCallback, useMemo, type ChangeEvent } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  X,
  AlertCircle,
  Check,
  ChevronDown,
  Loader2,
} from "lucide-react";
import useSWR from "swr";
import apiClient from "@/lib/apiClient";
import toast from "react-hot-toast";
import {
  BusinessCardConfiguration,
  BusinessCard,
  WorkspaceMember,
} from "./types";
import {
  PHONE_RULES,
  validatePhoneNumber,
  validateEmail,
  validateWebsite,
  validateFullName,
  validateDesignation,
  validateCompanyName,
  validateAddress,
  validateSocialLinkValue,
} from "./validation";
import { toPng } from "html-to-image";

function formatDrfErrors(err: unknown): string {
  if (err == null) return "";
  if (typeof err === "string") return err;
  if (Array.isArray(err)) {
    return err
      .map((e) => formatDrfErrors(e))
      .filter(Boolean)
      .join(" ");
  }
  if (typeof err === "object") {
    const parts: string[] = [];
    for (const v of Object.values(err as Record<string, unknown>)) {
      parts.push(formatDrfErrors(v));
    }
    return parts.filter(Boolean).join(" ");
  }
  return String(err);
}
import {
  inputModeForSocialLink,
  labelForSocialType,
  mergeTemplateSocialLinksWithCard,
  normalizeSocialLinkRows,
  placeholderForSocialLinkInput,
} from "@/lib/businessCardSocialLinks";
import * as Select from "@radix-ui/react-select";
import { PhoneCountryCodeSelect } from "@/components/ui/phone-country-code-select";
import { getDialCodeForIso, getIsoForDialCode } from "@/lib/phoneDialCodes";
import ShareTab from "./ShareTab";
import BusinessCardPreview from "./BusinessCardPreview";
import { getTemplateComponent } from "./templates";
import { resolveBusinessCardTemplate } from "./templates-config";
import { avatarPhotoSrcForDisplay } from "@/lib/avatar-photo-url";
import { getEffectiveShareUrl } from "@/lib/businessCardShareUrl";
import { UserAvatar } from "@/components/ui/user-avatar";
import { ProfilePictureEditor } from "@/components/settings/profile-picture-editor";

const BUSINESS_CARD_AVATAR_GROUP = "business-card-avatars";
const MAX_CARD_AVATAR_BYTES = 5 * 1024 * 1024;
const DRAFT_EXPIRY_MS = 30 * 60 * 1000; // 30 minutes

type PendingCardAvatarUpload = {
  s3Key: string;
  fileName: string;
  fileSize: number;
  mimeType: string;
};

// LocalStorage utilities for field-level persistence
const saveFieldToLocalStorage = (cardId: string, fieldName: string, value: any) => {
  if (!cardId) return;

  const key = `business_card_draft_${cardId}`;
  const existingDraft = localStorage.getItem(key);
  let draft: Record<string, any> = {};

  if (existingDraft) {
    try {
      draft = JSON.parse(existingDraft);
    } catch (e) {
      draft = {};
    }
  }

  // Update only the specific field
  draft[fieldName] = value;
  draft._lastUpdated = Date.now();
  draft._cardId = cardId;

  localStorage.setItem(key, JSON.stringify(draft));
};

const loadFieldsFromLocalStorage = (cardId: string): Record<string, any> => {
  if (!cardId) return {};

  const key = `business_card_draft_${cardId}`;
  const saved = localStorage.getItem(key);

  if (saved) {
    try {
      const draft = JSON.parse(saved);

      const lastUpdated = draft._lastUpdated;

      // ✅ check expiry
      if (lastUpdated && Date.now() - lastUpdated > DRAFT_EXPIRY_MS) {
        localStorage.removeItem(key); // 🧹 auto cleanup
        return {};
      }

      // Remove metadata fields
      const { _lastUpdated, _cardId, ...fields } = draft;
      return fields;
    } catch (e) {
      return {};
    }
  }
  return {};
};

export const clearDraftForCard = (cardId: string) => {
  const key = `business_card_draft_${cardId}`;
  localStorage.removeItem(key);
};

async function uploadCardAvatarToS3(
  workspaceId: string,
  file: File,
): Promise<{ s3Key: string; publicUrl: string }> {
  const presigned = (await apiClient.post(
    `/v1/${workspaceId}/attachments/presigned-url/`,
    {
      workspaceId,
      fileName: file.name,
      fileType: file.type,
      groupId: BUSINESS_CARD_AVATAR_GROUP,
    },
  )) as { url: string; s3Key: string; publicUrl: string };

  const s3Res = await fetch(presigned.url, {
    method: "PUT",
    headers: { "Content-Type": file.type },
    body: file,
  });
  if (!s3Res.ok) throw new Error("S3 upload failed");
  return { s3Key: presigned.s3Key, publicUrl: presigned.publicUrl };
}

async function registerBusinessCardAvatarAttachment(
  workspaceId: string,
  cardId: string,
  meta: PendingCardAvatarUpload,
): Promise<string> {
  const ext = meta.fileName.split(".").pop()?.toLowerCase() ?? "";
  const formData = new FormData();
  formData.append("module", "business_card");
  formData.append("module_id", String(cardId));
  formData.append("file_name", meta.fileName);
  formData.append("file_size", String(meta.fileSize));
  formData.append("mime_type", meta.mimeType);
  formData.append("s3_key", meta.s3Key);
  formData.append("type", "image");
  formData.append("extension_type", ext);

  const attachment = (await apiClient.post(
    `/v1/${workspaceId}/attachments/`,
    formData,
  )) as { url?: string | null };

  return attachment.url?.trim() || "";
}

function normalizeCardAvatarUrl(
  value: string | null | undefined,
): string | null {
  if (value == null) return null;
  const t = String(value).trim();
  return t || null;
}

/** Real photo URL for card preview `<img>` paths, or "" to use template initials (avoids ui-avatars + CORS). */
function effectiveCardFacePhotoSrc(
  cardAvatarUrl: string | null | undefined,
  selectedMemberId: string,
  membersList: WorkspaceMember[],
): string {
  const custom = normalizeCardAvatarUrl(cardAvatarUrl);
  const fromCard = avatarPhotoSrcForDisplay(custom);
  if (fromCard) return fromCard;
  const member = membersList.find((m) => m.id === selectedMemberId);
  return avatarPhotoSrcForDisplay(member?.user_avatar_url ?? null) ?? "";
}

interface CreateCardModalProps {
  isOpen: boolean;
  onClose: () => void;
  workspaceId: string;
  workspaceName: string;
  workspaceLogoUrl?: string;
  /** Workspace public subdomain slug for share / QR URLs. */
  workspaceSlug?: string | null;
  subdomainEnabled?: boolean;
  template: BusinessCardConfiguration;
  /** When creating or editing with multiple workspace templates, show a picker and notify parent on change */
  alternateTemplates?: BusinessCardConfiguration[];
  onTemplateChange?: (template: BusinessCardConfiguration) => void;
  /** After create/update; receive updated card from API when applicable (e.g. edit PATCH). */
  onSuccess: (updatedCard?: BusinessCard) => void;
  initialData?: BusinessCard | null;
  mode?: "create" | "edit" | "share";
}

export default function CreateCardModal({
  isOpen,
  onClose,
  workspaceId,
  workspaceName,
  workspaceLogoUrl,
  workspaceSlug,
  subdomainEnabled,
  template,
  alternateTemplates,
  onTemplateChange,
  onSuccess,
  initialData,
  mode = "create",
}: CreateCardModalProps) {
  const [form, setForm] = useState<Partial<BusinessCard>>({
    full_name: "",
    designation: "",
    company_name: workspaceName || "",
    location: "",
    bio: "",
    phone_country_code: "+1",
    phone_number: "",
    work_email: "",
    website: "",
    address: "",
    social_links: [],
  });
  const [submitting, setSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [createdCard, setCreatedCard] = useState<BusinessCard | null>(null);
  const [viewMode, setViewMode] = useState<"form" | "share">("form");
  const [selectedMemberId, setSelectedMemberId] = useState<string>("");
  const hiddenPreviewRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLDivElement | null>(null);
  const avatarFileInputRef = useRef<HTMLInputElement>(null);
  const pendingAvatarUploadRef = useRef<PendingCardAvatarUpload | null>(null);
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [avatarEditorOpen, setAvatarEditorOpen] = useState(false);
  const [avatarEditorImageSrc, setAvatarEditorImageSrc] = useState("");
  const [currentCardId, setCurrentCardId] = useState<string>("");
  const [savedFieldsIndicator, setSavedFieldsIndicator] = useState<Set<string>>(new Set());
  const selectedLayout = resolveBusinessCardTemplate(template.layout_id);

  const phoneRule =
    PHONE_RULES[form.phone_country_code ?? ""] ?? {
      min: 10,
      max: 15,
    };

  const phonePlaceholder =
    phoneRule.min === phoneRule.max
      ? `${phoneRule.max}-digit number`
      : `${phoneRule.min}-${phoneRule.max} digit number`;

  const showTemplatePicker =
    (mode === "create" || mode === "edit") &&
    !!alternateTemplates &&
    alternateTemplates.length > 1;

  const getStorageKey = () =>
    `business_card_draft_${initialData?.id ?? currentCardId ?? "new"}`;

  // Helper function to handle field changes with localStorage save
  const handleFieldChange = useCallback((fieldName: string, value: any) => {
    // Update form state
    setForm((prev) => ({ ...prev, [fieldName]: value }));

    const isEditMode = !!initialData?.id;

    // Save to localStorage immediately if we have a card ID
    if (isEditMode && currentCardId) {
      saveFieldToLocalStorage(currentCardId, fieldName, value);

      // Show saved indicator
      setSavedFieldsIndicator(prev => new Set(prev).add(fieldName));
      setTimeout(() => {
        setSavedFieldsIndicator(prev => {
          const next = new Set(prev);
          next.delete(fieldName);
          return next;
        });
      }, 1500);
    }

    // Clear field error if exists
    if (fieldErrors[fieldName]) {
      setFieldErrors((prev) => ({ ...prev, [fieldName]: "" }));
    }
  }, [currentCardId, fieldErrors]);

  // Reset state when modal opens/closes
  useEffect(() => {
    if (isOpen) {
      if (mode === "share" && initialData) {
        setCreatedCard(initialData);
        setCurrentCardId(initialData.id || "");
        setViewMode("share");
      } else if (initialData) {
        setCreatedCard(null);

        // Load saved fields from localStorage
        const savedFields = loadFieldsFromLocalStorage(initialData.id || "");
        const hasSavedFields = Object.keys(savedFields).length > 0;

        const tplLinks = normalizeSocialLinkRows(template.common_social_links);
        const social_links =
          tplLinks.length > 0
            ? mergeTemplateSocialLinksWithCard(
              tplLinks,
              initialData.social_links,
            )
            : initialData.social_links;

        if (hasSavedFields) {
          // Merge saved fields with initial data (saved takes priority)
          setForm({
            ...initialData,
            ...savedFields,
            social_links: savedFields.social_links || social_links,
            id: initialData.id,
          });
        } else {
          // No saved fields, use initial data
          setForm({
            ...initialData,
            social_links: social_links,
          });
        }
        setViewMode("form");
        setCurrentCardId(initialData.id || "");
        setFieldErrors({});
        pendingAvatarUploadRef.current = null;
      } else {
        const newId = crypto.randomUUID();
        setForm({
          full_name: "",
          designation: "",
          company_name: workspaceName || "",
          location: "",
          bio: "",
          phone_country_code: "+1",
          phone_number: "",
          work_email: "",
          website: "",
          address: "",
          social_links: normalizeSocialLinkRows(template.common_social_links),
        });
        setCreatedCard(null);
        setSelectedMemberId("");
        setViewMode("form");
        setCurrentCardId(newId);
        setFieldErrors({});
        pendingAvatarUploadRef.current = null;
      }
    }
  }, [isOpen, initialData, mode, workspaceName, template.id]);

  /** Create mode: when user switches workspace template, load that template’s default links. */
  useEffect(() => {
    if (!isOpen || initialData?.id) return;
    setForm((prev) => ({
      ...prev,
      social_links: normalizeSocialLinkRows(template.common_social_links),
    }));
  }, [template.id, isOpen, initialData?.id]);

  // Fetch workspace members
  const { data: members, isLoading: membersLoading } = useSWR(
    isOpen && workspaceId ? `workspace-members-${workspaceId}` : null,
    () => apiClient.getWorkspaceMembers(workspaceId),
  );

  const membersList = (
    Array.isArray(members) ? members : members?.results || []
  ) as WorkspaceMember[];

  const selectedMember = useMemo(
    () => membersList.find((m) => m.id === selectedMemberId),
    [membersList, selectedMemberId],
  );

  /** Create: default to first workspace member so batch create always has a user. */
  useEffect(() => {
    if (!isOpen || initialData?.id || membersList.length === 0) return;
    if (selectedMemberId) return;
    const first = membersList[0];
    setSelectedMemberId(first.id);
    setForm((prev) => ({
      ...prev,
      full_name: first.user_name || prev.full_name || "",
      work_email: first.user_email || prev.work_email || "",
      designation:
        first.role
          ?.replace("_", " ")
          .replace(/\b\w/g, (l: string) => l.toUpperCase()) ||
        prev.designation ||
        "",
      card_avatar_url: "",
    }));
    pendingAvatarUploadRef.current = null;
  }, [isOpen, initialData?.id, membersList, selectedMemberId]);

  // Sync selectedMemberId when members are loaded or initialData changes
  useEffect(() => {
    if (isOpen && initialData?.user && membersList.length > 0) {
      // Find the workspace member that matches this user ID
      const member = membersList.find((m) => m.user === initialData.user);
      if (member) {
        setSelectedMemberId(member.id);
      }
    }
  }, [isOpen, initialData?.user, membersList]);

  // Update company name if workspaceName changes
  useEffect(() => {
    if (workspaceName && !form.company_name) {
      setForm((prev) => ({ ...prev, company_name: workspaceName }));
    }
  }, [workspaceName]);

  const handleMemberSelect = (memberId: string) => {
    setSelectedMemberId(memberId);
    setFieldErrors((prev) => {
      if (!prev.member) return prev;
      const next = { ...prev, member: "" };
      return next;
    });
    const member = membersList.find((m) => m.id === memberId);
    if (member) {
      handleFieldChange("full_name", member.user_name || "");
      handleFieldChange("work_email", member.user_email || "");
      handleFieldChange(
        "designation",
        member.role
          ?.replace("_", " ")
          .replace(/\b\w/g, (l) => l.toUpperCase()) || ""
      );
      const avatar =
        member.user_avatar_url ||
        template.sample_avatar_image_url ||
        "";
      handleFieldChange("card_avatar_url", avatar || "");
      pendingAvatarUploadRef.current = null;
    }
  };

  const uploadEditedCardAvatar = async (file: File) => {
    if (!workspaceId) return;
    setAvatarUploading(true);
    try {
      const { s3Key, publicUrl } = await uploadCardAvatarToS3(
        workspaceId,
        file,
      );
      const meta: PendingCardAvatarUpload = {
        s3Key,
        fileName: file.name,
        fileSize: file.size,
        mimeType: file.type,
      };

      if (initialData?.id) {
        const registeredUrl = await registerBusinessCardAvatarAttachment(
          workspaceId,
          initialData.id,
          meta,
        );
        pendingAvatarUploadRef.current = null;
        handleFieldChange("card_avatar_url", registeredUrl || publicUrl);
      } else {
        pendingAvatarUploadRef.current = meta;
        handleFieldChange("card_avatar_url", publicUrl);
      }
      toast.success("Photo uploaded");
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Upload failed";
      toast.error(message);
    } finally {
      setAvatarUploading(false);
    }
  };

  const handleCardAvatarFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !workspaceId) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Please choose an image file");
      return;
    }
    if (file.size > MAX_CARD_AVATAR_BYTES) {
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
    if (avatarEditorImageSrc?.startsWith("blob:")) {
      URL.revokeObjectURL(avatarEditorImageSrc);
    }
    setAvatarEditorImageSrc("");
    setAvatarEditorOpen(false);
    await uploadEditedCardAvatar(editedFile);
  };

  // Field validation and dynamic rendering
  const enabledFieldsList = template.enabled_fields ?? [];
  const isFieldEnabled = (key: string) =>
    enabledFieldsList.length > 0 ? enabledFieldsList.includes(key) : true;
  const isFieldRequired = (key: string) =>
    template.required_fields.includes(key);

  // Build preview form filtered by template's enabled_fields (matches editor.tsx pattern)
  // Support both "company_name" and "company" for enabled_fields (API may use either)
  const isCompanyEnabled =
    isFieldEnabled("company_name") || isFieldEnabled("company");
  const getPreviewForm = (): BusinessCard =>
    ({
      ...form,
      full_name: isFieldEnabled("full_name") ? form.full_name || "" : "",
      card_title: "",
      designation: isFieldEnabled("designation") ? form.designation || "" : "",
      company_name: isCompanyEnabled
        ? form.company_name || (form as any).company || ""
        : "",
      phone_country_code: isFieldEnabled("phone_number")
        ? form.phone_country_code || "+1"
        : "",
      phone_number: isFieldEnabled("phone_number")
        ? form.phone_number || ""
        : "",
      work_email: isFieldEnabled("work_email") ? form.work_email || "" : "",
      website: isFieldEnabled("website") ? form.website || "" : "",
      address: isFieldEnabled("address") ? form.address || "" : "",
      location: isFieldEnabled("location") ? form.location || "" : "",
      bio: isFieldEnabled("bio") ? form.bio || "" : "",
      social_links: isFieldEnabled("social_links")
        ? (form.social_links || []).filter((l) => (l?.url || "").trim())
        : [],
      company_logo:
        (form.company_logo && String(form.company_logo).trim()) ||
        template.sample_company_logo_url?.trim() ||
        workspaceLogoUrl ||
        "",
      company_badge_logo:
        (form as BusinessCard).company_badge_logo?.trim() ||
        template.sample_badge_logo_url?.trim() ||
        undefined,
      avatar_url: effectiveCardFacePhotoSrc(
        (form as BusinessCard).card_avatar_url,
        selectedMemberId,
        membersList,
      ) || template.sample_avatar_image_url || "",
      content_alignment: template.content_alignment || "left",
    }) as BusinessCard;

  // Check if form has any changes (for enabling/disabling Update button in edit mode)
  const hasFormChanged = () => {
    if (!initialData?.id) return true; // Create mode: always allow
    // Workspace template changed after last sync — allow Save to regenerate image.
    if (initialData.template_config_outdated) return true;
    const savedTemplateId =
      initialData.template != null ? String(initialData.template) : "";
    if (String(template.id) !== savedTemplateId) return true;
    const compareKeys: (keyof BusinessCard)[] = [
      "full_name",
      "designation",
      "company_name",
      "location",
      "bio",
      "work_email",
      "phone_number",
      "phone_country_code",
      "website",
      "address",
      "company_logo",
    ];
    for (const k of compareKeys) {
      const a = (form[k] as any) ?? "";
      const b = (initialData[k] as any) ?? "";
      if (JSON.stringify(a) !== JSON.stringify(b)) return true;
    }
    if (
      JSON.stringify(form.social_links ?? []) !==
      JSON.stringify(initialData.social_links ?? [])
    )
      return true;
    // User/member assignment change (only when selection has synced)
    if (selectedMemberId) {
      const currentUser = membersList.find(
        (m) => m.id === selectedMemberId,
      )?.user;
      if (currentUser !== (initialData.user ?? "")) return true;
    }
    if (
      normalizeCardAvatarUrl((form as BusinessCard).card_avatar_url) !==
      normalizeCardAvatarUrl(initialData.card_avatar_url)
    ) {
      return true;
    }
    return false;
  };

  const validateForm = (): {
    valid: boolean;
    errors: Record<string, string>;
  } => {
    const errors: Record<string, string> = {};
    const requiredFields = template.required_fields ?? [];
    const enabledFields = template.enabled_fields ?? [];

    const isEnabled = (key: string) =>
      enabledFields.length === 0 || enabledFields.includes(key);
    const isRequired = (key: string) => requiredFields.includes(key);

    if (!initialData?.id && !selectedMemberId) {
      errors.member = "Select a team member";
    }

    // Full name
    if (isEnabled("full_name")) {
      const r = validateFullName(form.full_name ?? "", isRequired("full_name"));
      if (!r.valid && r.message) errors.full_name = r.message;
    }

    // Designation
    if (isEnabled("designation")) {
      const r = validateDesignation(
        form.designation ?? "",
        isRequired("designation"),
      );
      if (!r.valid && r.message) errors.designation = r.message;
    }

    // Company name
    if (isEnabled("company_name") || isEnabled("company")) {
      const r = validateCompanyName(
        form.company_name ?? (form as any).company ?? "",
        isRequired("company_name") || isRequired("company"),
      );
      if (!r.valid && r.message) errors.company_name = r.message;
    }

    // Email
    if (isEnabled("work_email")) {
      const r = validateEmail(form.work_email ?? "");
      if (!r.valid && r.message) errors.work_email = r.message;
      if (
        r.valid &&
        isRequired("work_email") &&
        !(form.work_email ?? "").trim()
      ) {
        errors.work_email = "Work email is required";
      }
    }

    // Phone number
    if (isEnabled("phone_number")) {
      const r = validatePhoneNumber(form.phone_number ?? "", form.phone_country_code ?? "");
      if (!r.valid && r.message) errors.phone_number = r.message;
      if (
        r.valid &&
        isRequired("phone_number") &&
        !(form.phone_number ?? "").trim()
      ) {
        errors.phone_number = "Phone number is required";
      }
    }

    // Website
    if (isEnabled("website")) {
      const r = validateWebsite(form.website ?? "");
      if (!r.valid && r.message) errors.website = r.message;
    }

    // Address
    if (isEnabled("address")) {
      const r = validateAddress(form.address ?? "");
      if (!r.valid && r.message) errors.address = r.message;
      if (r.valid && isRequired("address") && !(form.address ?? "").trim()) {
        errors.address = "Address is required";
      }
    }

    // Social links (multiple platforms)
    if (isEnabled("social_links")) {
      const links = form.social_links ?? [];
      const nonEmpty = links.filter((l) => (l?.url || "").trim());
      for (let i = 0; i < links.length; i++) {
        const row = links[i];
        const u = (row?.url || "").trim();
        if (row?.required === true && !u) {
          errors.social_links = `${labelForSocialType(row?.type || "other")} is required`;
          break;
        }
        if (!u) continue;
        const r = validateSocialLinkValue(row?.type, row?.url || "");
        if (!r.valid && r.message) {
          errors.social_links = r.message;
          break;
        }
      }
      if (
        !errors.social_links &&
        isRequired("social_links") &&
        nonEmpty.length === 0
      ) {
        errors.social_links = "At least one social link is required";
      }
    }

    setFieldErrors(errors);
    return { valid: Object.keys(errors).length === 0, errors };
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const { valid, errors } = validateForm();
    if (!valid) {
      const firstError = Object.values(errors)[0];
      if (firstError) toast.error(firstError);
      return;
    }

    setSubmitting(true);
    try {
      const selectedMember = membersList.find((m) => m.id === selectedMemberId);
      const isEditing = !!initialData?.id;
      const cardId = currentCardId;

      // Use backend image generation (Playwright) - no html2canvas
      if (isEditing) {
        const {
          image_url: _omitImg,
          avatar_url: _omitAvatar,
          user_profile_avatar_url: _omitMemberAvatar,
          ...formWithoutImage
        } = form as Record<string, unknown>;

        if (!previewRef.current) {
          throw new Error("Preview container not found");
        }

        const image = await toPng(previewRef.current, {
          cacheBust: true,
          pixelRatio: 2,
          quality: 0.8,
          skipFonts: true,
        });

        const patchPayload: Record<string, any> = {
          ...formWithoutImage,
          id: initialData?.id,
          user: selectedMember?.user || form.user,
          template: template.id,
          layout_id: selectedLayout.id,
          colors: template.colors,
          image_base64: image,
          card_avatar_url: normalizeCardAvatarUrl(
            (form as BusinessCard).card_avatar_url,
          ),
          social_links: (form.social_links || [])
            .filter((l) => (l?.url || "").trim())
            .map((l) => ({
              type: String(l?.type || "other"),
              url: String(l?.url || "").trim(),
            })),
        };
        const response = (await apiClient.patch(
          `/v1/users/workspaces/${workspaceId}/business-cards/${initialData?.id}/`,
          patchPayload,
        )) as BusinessCard;
        // Keep edit form (do not set createdCard — that shows the post-create share screen).
        const { avatar_url: _eff, ...cardRest } = response;
        setForm((prev) => ({ ...prev, ...cardRest }));
        toast.success("Business card updated successfully!");
        // Clear draft after successful save
        clearDraftForCard(initialData.id ?? "");
        onClose();
        onSuccess(response);
      } else {
        const {
          image_url: _omitImg2,
          avatar_url: _omitAvatar2,
          user_profile_avatar_url: _omitMemberAvatar2,
          ...formWithoutImage
        } = form as Record<string, unknown>;

        if (!previewRef.current) {
          throw new Error("Preview container not found");
        }

        const image = await toPng(previewRef.current, {
          cacheBust: true,
          pixelRatio: 2,
          quality: 0.8,
          skipFonts: true,
        });

        const createItem = {
          ...formWithoutImage,
          id: cardId,
          user: selectedMember?.user,
          template: template.id,
          layout_id: selectedLayout.id,
          colors: template.colors,
          image_base64: image,
          card_avatar_url: normalizeCardAvatarUrl(
            (form as BusinessCard).card_avatar_url,
          ),
          social_links: (form.social_links || [])
            .filter((l) => (l?.url || "").trim())
            .map((l) => ({
              type: String(l?.type || "other"),
              url: String(l?.url || "").trim(),
            })),
        };
        const response = (await apiClient.post(
          `/v1/users/workspaces/${workspaceId}/business-cards/batch/`,
          {
            items: [createItem],
          },
        )) as any;

        // console.log("Image URL:", response.image_url);

        if (response.created && response.created.length > 0) {
          const newCard = response.created[0] as BusinessCard;
          const pending = pendingAvatarUploadRef.current;
          if (pending?.s3Key && newCard?.id) {
            try {
              await registerBusinessCardAvatarAttachment(
                workspaceId,
                newCard.id,
                pending,
              );
            } catch (attachErr) {
              console.error(
                "Failed to register card photo attachment",
                attachErr,
              );
              toast.error(
                "Card saved, but linking the uploaded photo in attachments failed.",
              );
            }
          }
          pendingAvatarUploadRef.current = null;
          setCreatedCard(newCard);
          toast.success("Business card created successfully!");
          onSuccess(undefined);
        } else if (response.errors && response.errors.length > 0) {
          const detail = formatDrfErrors(response.errors[0]?.errors);
          toast.error(detail || "Failed to create business card");
        } else {
          toast.error(
            "Could not create card. Select a team member and check required fields.",
          );
        }
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to process business card");
    } finally {
      setSubmitting(false);
    }
  };

  const renderField = (key: string, label: string, type: string = "text") => {
    if (!isFieldEnabled(key)) return null;

    const error = fieldErrors[key];
    const inputClass = `w-full rounded-lg border px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/25 ${error
      ? "border-red-500 focus:border-red-500"
      : "border-gray-300 focus:border-primary"
      }`;

    return (
      <div className="mb-3">
        <label className="mb-1 block text-xs font-medium text-gray-600">
          {template.field_labels[key] || label}{" "}
          {isFieldRequired(key) && <span className="text-red-500">*</span>}
        </label>
        {type === "textarea" ? (
          <textarea
            value={(form[key as keyof BusinessCard] as string) || ""}
            onChange={(e) => handleFieldChange(key, e.target.value)}
            className={inputClass}
            rows={3}
          />
        ) : (
          <input
            type={type}
            value={(form[key as keyof BusinessCard] as string) || ""}
            onChange={(e) => {
              handleFieldChange(key, e.target.value);
            }}
            className={inputClass}
          />
        )}
        {error && <p className="mt-1 text-xs text-red-500">{error}</p>}
      </div>
    );
  };

  return (
    <>
      <Dialog.Root open={isOpen} onOpenChange={onClose}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px]" />
          <Dialog.Content
            className={`fixed left-1/2 top-1/2 z-50 flex min-h-0 max-h-[92vh] w-[calc(100%-2rem)] max-w-5xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border border-gray-200 bg-white p-0 shadow-xl focus:outline-none ${createdCard ? "h-[min(92vh,860px)]" : "h-[min(92vh,860px)]"
              }`}
          >
            <Dialog.Description className="sr-only">
              Create or edit a workspace business card: choose template, member,
              and details; preview updates as you type.
            </Dialog.Description>
            {!createdCard ? (
              <>
                <div className="flex shrink-0 items-center justify-between border-b border-gray-100 px-6 py-4">
                  <Dialog.Title className="text-base font-semibold text-gray-900">
                    {initialData?.id
                      ? "Edit business card"
                      : "Create business card"}
                  </Dialog.Title>
                  <Dialog.Close className="rounded-lg p-1.5 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600">
                    <X className="h-5 w-5" />
                  </Dialog.Close>
                </div>

                {initialData?.id &&
                  initialData.template_config_outdated &&
                  mode !== "share" && (
                    <div className="flex shrink-0 items-start gap-2 border-b border-amber-100 bg-amber-50/90 px-6 py-3 text-sm text-amber-950">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                      <span>
                        This card was built from an older template version.
                        Save to sync with the latest design and fields.
                      </span>
                    </div>
                  )}

                <form
                  onSubmit={handleSubmit}
                  className="flex min-h-0 flex-1 flex-col overflow-hidden"
                >
                  {/* Scrollable body: left (member + details) | right (preview). Footer stays pinned below. */}
                  <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
                    {/* Left: team member (above Card Details) + form fields — scrolls independently */}
                    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto overscroll-contain px-6 py-5 lg:max-w-[52%] lg:shrink-0 lg:border-r lg:border-gray-100 lg:pr-6">
                      {showTemplatePicker && (
                        <div className="mb-5 shrink-0">
                          <label className="mb-1 block text-xs font-medium text-gray-600">
                            Card template
                          </label>
                          <Select.Root
                            value={template.id}
                            onValueChange={(id) => {
                              const next = alternateTemplates!.find(
                                (t) => t.id === id,
                              );
                              if (next) onTemplateChange?.(next);
                            }}
                          >
                            <Select.Trigger className="flex h-10 w-full items-center justify-between gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 transition-colors hover:border-gray-300 focus:border-gray-400 focus:outline-none focus:ring-2 focus:ring-gray-200">
                              <Select.Value placeholder="Choose a template…" />
                              <Select.Icon>
                                <ChevronDown className="h-4 w-4 text-gray-400" />
                              </Select.Icon>
                            </Select.Trigger>
                            <Select.Portal>
                              <Select.Content className="z-[100] mt-1 max-h-[280px] w-[var(--radix-select-trigger-width)] overflow-hidden rounded-xl border border-gray-200 bg-white shadow-xl animate-in fade-in zoom-in-95">
                                <Select.Viewport className="p-1">
                                  {alternateTemplates!.map((t) => (
                                    <Select.Item
                                      key={t.id}
                                      value={t.id}
                                      className="relative flex cursor-default select-none items-center rounded-lg py-3 pl-10 pr-4 text-sm font-medium text-gray-700 outline-none transition-colors hover:bg-primary/10 hover:text-foreground focus:bg-primary/10 focus:text-foreground"
                                    >
                                      <Select.ItemText>
                                        <span className="font-semibold">
                                          {t.name}
                                          {t.is_active ? (
                                            <span className="ml-2 text-xs font-normal text-primary">
                                              (default)
                                            </span>
                                          ) : null}
                                        </span>
                                      </Select.ItemText>
                                      <Select.ItemIndicator className="absolute left-3 flex h-4 w-4 items-center justify-center">
                                        <Check className="h-4 w-4 text-primary" />
                                      </Select.ItemIndicator>
                                    </Select.Item>
                                  ))}
                                </Select.Viewport>
                              </Select.Content>
                            </Select.Portal>
                          </Select.Root>
                        </div>
                      )}

                      <div className="mb-5 shrink-0">
                        <label className="mb-1 block text-xs font-medium text-gray-600">
                          Team member
                        </label>
                        <div className="relative">
                          <Select.Root
                            value={selectedMemberId}
                            onValueChange={handleMemberSelect}
                          >
                            <Select.Trigger className="flex min-h-[52px] w-full items-center justify-between gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 transition-colors hover:border-gray-300 focus:border-gray-400 focus:outline-none focus:ring-2 focus:ring-gray-200">
                              <Select.Value
                                placeholder="Select a workspace member..."
                                className="min-w-0 flex-1 text-left"
                              >
                                {selectedMember ? (
                                  <span className="flex min-w-0 flex-col items-start gap-0.5 leading-tight">
                                    <span className="truncate text-sm font-medium text-gray-900">
                                      {selectedMember.user_name}
                                    </span>
                                    <span className="truncate text-xs text-gray-500">
                                      {selectedMember.user_email}
                                    </span>
                                  </span>
                                ) : null}
                              </Select.Value>
                              <Select.Icon>
                                <ChevronDown className="h-4 w-4 text-gray-400" />
                              </Select.Icon>
                            </Select.Trigger>

                            <Select.Portal>
                              <Select.Content className="z-[100] mt-1 max-h-[300px] w-[var(--radix-select-trigger-width)] overflow-hidden rounded-xl border border-gray-200 bg-white shadow-xl animate-in fade-in zoom-in-95">
                                <Select.ScrollUpButton className="flex h-6 items-center justify-center bg-white text-gray-400">
                                  <ChevronDown className="h-4 w-4 rotate-180" />
                                </Select.ScrollUpButton>
                                <Select.Viewport className="p-1">
                                  {membersLoading ? (
                                    <div className="px-4 py-3 text-sm italic text-gray-500">
                                      Loading members...
                                    </div>
                                  ) : membersList.length === 0 ? (
                                    <div className="px-4 py-3 text-sm italic text-gray-500">
                                      No members found
                                    </div>
                                  ) : (
                                    membersList.map((member) => (
                                      <Select.Item
                                        key={member.id}
                                        value={member.id}
                                        textValue={`${member.user_name} ${member.user_email}`}
                                        className="relative flex cursor-default select-none items-center rounded-lg py-2.5 pl-9 pr-3 text-sm outline-none transition-colors hover:bg-gray-50 focus:bg-gray-50 data-[disabled]:pointer-events-none data-[disabled]:opacity-50"
                                      >
                                        <Select.ItemText>
                                          <div className="flex min-w-0 flex-col gap-0.5">
                                            <span className="truncate font-medium text-gray-900">
                                              {member.user_name}
                                            </span>
                                            <span className="truncate text-xs text-gray-500">
                                              {member.user_email}
                                              {member.role
                                                ? ` · ${member.role.replace("_", " ")}`
                                                : ""}
                                            </span>
                                          </div>
                                        </Select.ItemText>
                                        <Select.ItemIndicator className="absolute left-2.5 flex h-4 w-4 items-center justify-center">
                                          <Check className="h-3.5 w-3.5 text-gray-900" />
                                        </Select.ItemIndicator>
                                      </Select.Item>
                                    ))
                                  )}
                                </Select.Viewport>
                                <Select.ScrollDownButton className="flex h-6 items-center justify-center bg-white text-gray-400">
                                  <ChevronDown className="h-4 w-4" />
                                </Select.ScrollDownButton>
                              </Select.Content>
                            </Select.Portal>
                          </Select.Root>
                        </div>
                        {fieldErrors.member && (
                          <p className="mt-1.5 text-xs text-red-500">
                            {fieldErrors.member}
                          </p>
                        )}
                      </div>

                      <div className="mb-5 shrink-0 border-t border-gray-100 pt-5">
                        <label className="mb-2 block text-xs font-medium text-gray-600">
                          Profile photo
                        </label>

                        <div className="flex items-center gap-4">
                          <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full bg-gray-100">
                            <UserAvatar
                              name={form.full_name}
                              email={form.work_email}
                              toneSeed={`${form.full_name}|${form.work_email}|${selectedMemberId}`}
                              src={
                                effectiveCardFacePhotoSrc(
                                  (form as BusinessCard).card_avatar_url,
                                  selectedMemberId,
                                  membersList,
                                ) || undefined
                              }
                              size="lg"
                              className="!h-14 !w-14 text-base"
                            />
                          </div>
                          <div className="min-w-0 flex-1 space-y-1.5">
                            <input
                              ref={avatarFileInputRef}
                              type="file"
                              accept="image/*"
                              className="sr-only"
                              onChange={handleCardAvatarFileChange}
                              disabled={avatarUploading}
                            />
                            <button
                              type="button"
                              disabled={avatarUploading}
                              onClick={() =>
                                avatarFileInputRef.current?.click()
                              }
                              className="inline-flex items-center rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-60"
                            >
                              {avatarUploading ? (
                                <>
                                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                                  Uploading…
                                </>
                              ) : (
                                "Upload photo"
                              )}
                            </button>
                            {selectedMemberId ? (
                              <button
                                type="button"
                                className="block text-xs text-gray-500 hover:text-gray-700"
                                onClick={() => {
                                  pendingAvatarUploadRef.current = null;
                                  handleFieldChange("card_avatar_url", "");
                                }}
                              >
                                Use account profile photo
                              </button>
                            ) : null}
                          </div>
                        </div>
                      </div>

                      <div className="border-t border-gray-100 pt-5">
                        <p className="mb-3 text-xs font-medium text-gray-600">
                          Card details
                        </p>

                        <div className="min-w-0 pb-1">
                          {renderField("full_name", "Full Name")}
                          {renderField("designation", "Job Title")}
                          {renderField("company_name", "Company")}
                          {renderField("location", "Location")}
                          {renderField("bio", "Bio", "textarea")}
                          {renderField("work_email", "Work Email", "email")}
                          <div className="mb-3">
                            {isFieldEnabled("phone_number") && (
                              <>
                                <label className="mb-1 block text-xs font-medium text-gray-600">
                                  {template.field_labels?.phone_number ||
                                    "Phone Number"}{" "}
                                  {isFieldRequired("phone_number") && (
                                    <span className="text-red-500">*</span>
                                  )}
                                </label>
                                <div className="flex gap-2">
                                  <PhoneCountryCodeSelect
                                    value={getIsoForDialCode(
                                      form.phone_country_code || "+1"
                                    )}
                                    onValueChange={(iso2) =>
                                      handleFieldChange(
                                        "phone_country_code",
                                        getDialCodeForIso(iso2)
                                      )
                                    }
                                    triggerClassName="h-auto w-[130px] rounded-lg border-gray-300 py-2 text-sm"
                                  />
                                  <input
                                    type="tel"
                                    inputMode="numeric"
                                    placeholder={phonePlaceholder}
                                    value={form.phone_number || ""}
                                    maxLength={phoneRule.max}
                                    onChange={(e) => {
                                      const digits = e.target.value.replace(/\D/g, "");
                                      handleFieldChange(
                                        "phone_number",
                                        digits.slice(0, phoneRule.max)
                                      );
                                      if (fieldErrors.phone_number)
                                        setFieldErrors((prev) => ({
                                          ...prev,
                                          phone_number: "",
                                        }));
                                    }}
                                    className={`flex-1 rounded-lg border px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/25 ${fieldErrors.phone_number
                                      ? "border-red-500 focus:border-red-500"
                                      : "border-gray-300 focus:border-primary"
                                      }`}
                                  />
                                </div>
                                {fieldErrors.phone_number && (
                                  <p className="mt-1 text-xs text-red-500">
                                    {fieldErrors.phone_number}
                                  </p>
                                )}
                              </>
                            )}
                          </div>
                          {renderField("website", "Website", "url")}
                          {renderField("address", "Address", "textarea")}
                          {isFieldEnabled("social_links") && (
                            <div className="mb-3">
                              <label className="mb-1 block text-xs font-medium text-gray-600">
                                {template.field_labels?.social_links ||
                                  "Social links"}{" "}
                                {(isFieldRequired("social_links") ||
                                  (form.social_links || []).some(
                                    (l) => l?.required === true,
                                  )) && (
                                    <span className="text-red-500">*</span>
                                  )}
                              </label>
                              <div className="space-y-2">
                                {(form.social_links || []).map((link, idx) => (
                                  <div key={`social-link-row-${idx}`}>
                                    <label className="mb-1 block text-xs font-medium text-gray-600">
                                      {labelForSocialType(link.type || "other")}
                                      {link.required === true && (
                                        <span className="text-red-500"> *</span>
                                      )}
                                    </label>
                                    <input
                                      type="text"
                                      inputMode={inputModeForSocialLink(
                                        link.type || "other",
                                      )}
                                      autoComplete="off"
                                      value={link.url ?? ""}
                                      onChange={(e) => {
                                        const url = e.target.value;
                                        setForm((prev) => {
                                          const next = [
                                            ...(prev.social_links || []),
                                          ];
                                          next[idx] = {
                                            ...next[idx],
                                            url,
                                          };
                                          return { ...prev, social_links: next };
                                        });
                                        // Save to localStorage
                                        const updatedLinks = [...(form.social_links || [])];
                                        updatedLinks[idx] = { ...updatedLinks[idx], url };
                                        handleFieldChange("social_links", updatedLinks);
                                        if (fieldErrors.social_links)
                                          setFieldErrors((prev) => ({
                                            ...prev,
                                            social_links: "",
                                          }));
                                      }}
                                      placeholder={placeholderForSocialLinkInput(
                                        link.type || "other",
                                      )}
                                      className={`w-full rounded-lg border px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/25 ${fieldErrors.social_links
                                        ? "border-red-500 focus:border-red-500"
                                        : "border-gray-300 focus:border-primary"
                                        }`}
                                    />
                                  </div>
                                ))}
                              </div>
                              {fieldErrors.social_links && (
                                <p className="mt-1 text-xs text-red-500">
                                  {fieldErrors.social_links}
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-gray-50/60 px-6 py-5 lg:min-h-0">
                      <p className="mb-4 shrink-0 text-xs font-medium text-gray-500">
                        Preview
                      </p>
                      <div className="flex min-h-[280px] flex-1 items-center justify-center overflow-auto rounded-lg border border-gray-100 bg-white p-6 lg:min-h-0">
                        <div
                          className={`flex w-full max-w-full items-center justify-center ${selectedLayout.orientation === "portrait"
                            ? "aspect-[380/600] max-h-[min(100%,68vh)]"
                            : "aspect-[600/380] max-h-[min(100%,52vh)]"
                            }`}
                        >
                          <BusinessCardPreview
                            form={getPreviewForm()}
                            template={selectedLayout}
                            colors={template.colors}
                            id={currentCardId}
                            bannerImageUrl={template.banner_image_url}
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Hidden Preview for capture - direct template render at exact size, no scaling */}
                  <div
                    className="fixed pointer-events-none"
                    style={{
                      left: "-99999px",
                      top: 0,
                      width:
                        selectedLayout.orientation === "portrait"
                          ? "380px"
                          : "600px",
                      height: "auto", // Allow content to expand
                    }}
                  >
                    <div
                      ref={previewRef}
                      style={{
                        width:
                          selectedLayout.orientation === "portrait"
                            ? "380px"
                            : "600px",
                        height: "auto", // Allow content to expand
                        overflow: "visible",
                      }}
                      id="business-card-image"
                      className="rounded-2xl"
                    >
                      {(() => {
                        const TemplateComponent = getTemplateComponent(
                          selectedLayout.id,
                        );
                        const qrValue = currentCardId
                          ? getEffectiveShareUrl({
                              cardId: currentCardId,
                              workspaceId,
                              workspaceSlug,
                              subdomainEnabled,
                              publicOrigin: "",
                            })
                          : "";
                        return (
                          <TemplateComponent
                            form={getPreviewForm()}
                            qrValue={qrValue}
                            colors={template.colors}
                            bannerImageUrl={template.banner_image_url}
                            hideQr
                          />
                        );
                      })()}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center justify-end gap-2 border-t border-gray-100 bg-white px-6 py-3.5">
                    <button
                      type="button"
                      onClick={onClose}
                      className="rounded-lg px-4 py-2 text-sm font-medium text-gray-600 transition-colors hover:bg-gray-50"
                      disabled={submitting}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="rounded-lg bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
                      disabled={
                        submitting || (!!initialData?.id && !hasFormChanged())
                      }
                    >
                      {submitting
                        ? "Processing..."
                        : initialData?.id
                          ? "Update Card"
                          : "Create Card"}
                    </button>
                  </div>
                </form>
              </>
            ) : (
              <div className="flex h-full min-h-0 flex-col">
                <div className="flex shrink-0 items-center justify-between border-b border-gray-100 px-6 py-4">
                  <Dialog.Title className="text-base font-semibold text-gray-900">
                    {mode === "share" ? "Share your card" : "Card ready"}
                  </Dialog.Title>
                  <button
                    onClick={onClose}
                    className="rounded-lg p-1.5 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>

                <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                  <ShareTab
                    form={createdCard}
                    workspaceId={workspaceId}
                    workspaceSlug={workspaceSlug}
                    subdomainEnabled={subdomainEnabled}
                    workspaceLogoUrl={workspaceLogoUrl}
                    workspaceTemplate={template}
                    template={resolveBusinessCardTemplate(
                      createdCard.layout_id || template.layout_id,
                    )}
                    colors={createdCard.colors || template.colors}
                    bannerImageUrl={template.banner_image_url}
                  />
                </div>

                <div className="flex shrink-0 items-center justify-end border-t border-gray-100 px-6 py-3.5">
                  <button
                    onClick={onClose}
                    className="rounded-lg bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
                  >
                    Done
                  </button>
                </div>
              </div>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      <ProfilePictureEditor
        open={avatarEditorOpen}
        imageSrc={avatarEditorImageSrc}
        onCancel={handleAvatarEditorCancel}
        onApply={handleAvatarEditorApply}
      />
    </>
  );
}
