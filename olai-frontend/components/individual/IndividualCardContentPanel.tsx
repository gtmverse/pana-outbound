import {
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from "react";
import { isDefaultPanaLogo } from "@/lib/cardBrandLogo";
import {
  Award,
  Building2,
  Calendar,
  Check,
  Clock,
  Globe,
  Heading,
  ImagePlus,
  Link as LinkIcon,
  Mail,
  MapPin,
  Phone,
  Plus,
  User,
  UserRound,
  Users,
  X,
} from "lucide-react";
import toast from "react-hot-toast";
import { SocialLinkIcon } from "@/components/business-cards/SocialLinkIcon";
import { ProfilePictureEditor } from "@/components/settings/profile-picture-editor";
import type { BusinessCard } from "@/components/business-cards/types";
import {
  fieldTitle,
  IndividualCardDetailDialog,
  type DetailDraft,
} from "@/components/individual/IndividualCardDetailDialog";
import {
  canonicalizeSocialUrl,
  displaySocialInputValue,
  labelForSocialType,
} from "@/lib/businessCardSocialLinks";
import { layoutSupportsCoverPhoto } from "@/lib/individualBusinessCardCatalog";
import { getDialCodeForIso, getIsoForDialCode } from "@/lib/phoneDialCodes";
import { Input } from "@/components/ui/input";
import apiClient from "@/lib/apiClient";
import { cn } from "@/lib/utils";

const AVATAR_GROUP = "business-card-avatars";
const LOGO_GROUP = "business-card-logos";
const BANNER_GROUP = "business-card-banners";
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_LOGO_BYTES = 2 * 1024 * 1024;

type AssetKind = "avatar" | "cover" | "logo";

const ASSET_CROP: Record<
  AssetKind,
  {
    title: string;
    aspect: number;
    cropShape: "round" | "rect";
    outputType: "image/jpeg" | "image/png";
    filePrefix: string;
  }
> = {
  avatar: {
    title: "Edit profile photo",
    aspect: 1,
    cropShape: "round",
    outputType: "image/jpeg",
    filePrefix: "profile",
  },
  cover: {
    title: "Edit cover image",
    aspect: 16 / 9,
    cropShape: "rect",
    outputType: "image/jpeg",
    filePrefix: "cover",
  },
  logo: {
    title: "Edit company logo",
    aspect: 3,
    cropShape: "rect",
    outputType: "image/png",
    filePrefix: "logo",
  },
};

const SOCIAL_ADD_TYPES = [
  "twitter",
  "instagram",
  "threads",
  "facebook",
  "youtube",
  "snapchat",
  "tiktok",
  "twitch",
  "yelp",
  "whatsapp",
  "signal",
  "discord",
  "telegram",
  "github",
  "venmo",
  "paypal",
  "skype",
  "calendly",
  "cashapp",
  "linkedin",
] as const;

type FieldId =
  | "name"
  | "designation"
  | "department"
  | "company_name"
  | "accreditations"
  | "headline"
  | "event"
  | "location"
  | "hours"
  | "event_date"
  | "phone"
  | "email"
  | "website"
  | "address"
  | "link";

type DetailKey =
  | { kind: "field"; id: FieldId }
  | { kind: "email-extra"; index: number }
  | { kind: "social"; index: number };

async function uploadImageToS3(
  workspaceId: string,
  file: File,
  groupId: string,
) {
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
  return presigned.publicUrl;
}

function readImageAspect(file: File): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      const aspect =
        image.naturalWidth > 0 && image.naturalHeight > 0
          ? image.naturalWidth / image.naturalHeight
          : 1;
      URL.revokeObjectURL(url);
      resolve(Math.min(4, Math.max(0.4, aspect)));
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(3);
    };
    image.src = url;
  });
}

function socialLinksOf(form: BusinessCard) {
  return Array.isArray(form.social_links) ? form.social_links : [];
}

function firstSocial(form: BusinessCard, type: string) {
  return socialLinksOf(form).find(
    (row) => String(row.type || "").toLowerCase() === type,
  );
}

function splitExt(value: string): [string, string] {
  const match = value.match(/^(.*?)(?:\s*x\s*(\w+))?$/i);
  return [match?.[1]?.trim() || value, match?.[2] || ""];
}

function upsertSocial(
  form: BusinessCard,
  type: string,
  url: string,
  label?: string,
) {
  const links = [...socialLinksOf(form)];
  const index = links.findIndex(
    (row) => String(row.type || "").toLowerCase() === type,
  );
  const next = { type, url, ...(label ? { label } : {}) };
  if (index >= 0) {
    links[index] = { ...links[index], ...next };
  } else {
    links.push(next);
  }
  return links;
}

function removeSocialType(form: BusinessCard, type: string) {
  return socialLinksOf(form).filter(
    (row) => String(row.type || "").toLowerCase() !== type,
  );
}

const EVENT_FIELD_HEADING: Record<string, string> = {
  company_name: "Second title",
  department: "I'm interested in",
  accreditations: "Looking to meet",
  headline: "Footer line",
  event: "Event",
  location: "Location",
  event_date: "Dates",
};

export function IndividualCardContentPanel({
  workspaceId,
  form,
  layoutId,
  patchForm,
}: {
  workspaceId: string;
  form: BusinessCard;
  layoutId?: string;
  patchForm: (patch: Partial<BusinessCard>, immediate?: boolean) => void;
}) {
  const eventLayout = layoutId === "template-26";
  const [pinned, setPinned] = useState<Set<FieldId>>(() => {
    const next = new Set<FieldId>(["name"]);
    if (form.designation?.trim()) next.add("designation");
    if (firstSocial(form, "department")?.url) next.add("department");
    if (form.company_name?.trim()) next.add("company_name");
    if (firstSocial(form, "accreditations")?.url) next.add("accreditations");
    if (form.bio?.trim()) next.add("headline");
    if (form.card_title?.trim()) next.add("event");
    if (form.location?.trim()) next.add("location");
    if (firstSocial(form, "hours")?.url) next.add("hours");
    if (firstSocial(form, "event_date")?.url) next.add("event_date");
    if (form.phone_number?.trim()) next.add("phone");
    if (form.work_email?.trim()) next.add("email");
    if (form.website?.trim()) next.add("website");
    if (form.address?.trim()) next.add("address");
    return next;
  });
  const [dialog, setDialog] = useState<{
    draft: DetailDraft;
    editing: DetailKey | null;
  } | null>(null);
  const [uploading, setUploading] = useState<AssetKind | null>(null);
  const [cropEditor, setCropEditor] = useState<{
    kind: AssetKind;
    src: string;
    aspect?: number;
  } | null>(null);
  const avatarRef = useRef<HTMLInputElement>(null);
  const coverRef = useRef<HTMLInputElement>(null);
  const logoRef = useRef<HTMLInputElement>(null);

  const extraEmails = useMemo(
    () =>
      socialLinksOf(form)
        .map((row, index) => ({ row, index }))
        .filter(({ row }) => String(row.type || "").toLowerCase() === "email"),
    [form],
  );
  const extraLinks = useMemo(
    () =>
      socialLinksOf(form)
        .map((row, index) => ({ row, index }))
        .filter(({ row }) => {
          const type = String(row.type || "").toLowerCase();
          return ![
            "email",
            "department",
            "accreditations",
            "phone",
            "website",
            "address",
            "location",
            "event",
            "hours",
            "event_date",
            "caption",
          ].includes(type);
        }),
    [form],
  );

  const emailCount =
    (pinned.has("email") || Boolean(form.work_email?.trim()) ? 1 : 0) +
    extraEmails.length;

  const details = useMemo(() => {
    const rows: Array<{
      key: string;
      row: DetailKey;
      type: string;
      label: string;
      customLabel?: string;
      value: string;
      icon: "name" | "designation" | "department" | "company" | "accreditations" | "headline" | "phone" | "email" | "website" | "address" | "social";
      socialType?: string;
      deletable: boolean;
    }> = [];

    const captionOf = (key: string) =>
      (form.social_links || []).find(
        (row) =>
          String(row.type || "").toLowerCase() === "caption" &&
          String(row.url || "") === key,
      )?.label || "";

    const pushField = (
      id: FieldId,
      type: string,
      value: string,
      icon: (typeof rows)[number]["icon"],
      extraLabel?: string,
      deletable = true,
    ) => {
      const alwaysVisible = [
        "designation",
        "company_name",
        "headline",
        "event",
        "location",
        "hours",
        "phone",
        "email",
        "website",
      ].includes(id);
      if (!alwaysVisible && !pinned.has(id) && !value.trim()) return;
      rows.push({
        key: id,
        row: { kind: "field", id },
        type,
        label:
          (eventLayout && EVENT_FIELD_HEADING[type]) ||
          (type === "event" ? "Badge" : type === "hours" ? "Working hours" : fieldTitle(type)),
        customLabel: extraLabel,
        value,
        icon,
        deletable,
      });
    };

    pushField("designation", "designation", form.designation || "", "designation", captionOf("designation"));
    pushField(
      "department",
      "department",
      firstSocial(form, "department")?.url || "",
      "department",
      firstSocial(form, "department")?.label,
    );
    pushField(
      "company_name",
      "company_name",
      form.company_name || "",
      "company",
      captionOf("company_name"),
    );
    pushField(
      "accreditations",
      "accreditations",
      firstSocial(form, "accreditations")?.url || "",
      "accreditations",
      firstSocial(form, "accreditations")?.label,
    );
    pushField("headline", "headline", form.bio || "", "headline", captionOf("headline"));
    pushField("event", "event", form.card_title || "", "headline", captionOf("event"));
    pushField("location", "location", form.location || "", "address", captionOf("location"));
    pushField("hours", "hours", firstSocial(form, "hours")?.url || "", "designation", firstSocial(form, "hours")?.label);
    if (eventLayout) {
      pushField(
        "event_date",
        "event_date",
        firstSocial(form, "event_date")?.url || "",
        "designation",
        firstSocial(form, "event_date")?.label,
      );
    }
    pushField("phone", "phone", form.phone_number || "", "phone", captionOf("phone"));
    pushField("email", "email", form.work_email || "", "email", captionOf("email"));
    extraEmails.forEach(({ row, index }) => {
      rows.push({
        key: `email-extra-${index}`,
        row: { kind: "email-extra", index },
        type: "email",
        label: "Email",
        customLabel: row.label,
        value: row.url || "",
        icon: "email",
        deletable: true,
      });
    });
    pushField("website", "website", form.website || "", "website", captionOf("website"));
    pushField("address", "address", form.address || "", "address", captionOf("address"));
    extraLinks.forEach(({ row, index }) => {
      const type = String(row.type || "link").toLowerCase();
      rows.push({
        key: `social-${index}`,
        row: { kind: "social", index },
        type,
        label: type === "link" ? "Link" : type === "twitter" ? "X" : labelForSocialType(type),
        customLabel: row.label,
        value: row.url || "",
        icon: "social",
        socialType: type,
        deletable: true,
      });
    });
    return rows;
  }, [eventLayout, extraEmails, extraLinks, form, pinned]);

  const countryIso = getIsoForDialCode(form.phone_country_code || "+1");

  function emptyDraft(type: string, value = "", label = ""): DetailDraft {
    const [phoneValue, ext] = splitExt(value);
    const shown =
      type === "phone" ||
      type === "signal" ||
      type === "whatsapp" ||
      type === "telegram"
        ? type === "phone"
          ? phoneValue
          : value
        : displaySocialInputValue(type, value);
    const heading = eventLayout
      ? EVENT_FIELD_HEADING[type]
      : type === "event"
        ? "Badge"
        : type === "hours"
          ? "Working hours"
          : undefined;
    return {
      type,
      value: shown,
      label,
      ...(heading ? { heading } : {}),
      ext: type === "phone" ? ext : "",
      international: type === "phone" ? Boolean(form.phone_country_code && form.phone_country_code !== "+1") : false,
      countryIso,
    };
  }

  function openAdd(type: string) {
    if (type === "name") {
      openEdit({ kind: "field", id: "name" }, "name", form.full_name || "", "");
      return;
    }
    const singleton = [
      "designation",
      "department",
      "company_name",
      "accreditations",
      "headline",
      "event",
      "location",
      "hours",
      "event_date",
      "phone",
      "website",
      "address",
    ].includes(type);
    if (singleton && (pinned.has(type as FieldId) || currentFieldValue(type))) {
      openEdit({ kind: "field", id: type as FieldId }, type, currentFieldValue(type), currentFieldLabel(type));
      return;
    }
    if (type === "email" && !pinned.has("email") && !form.work_email?.trim()) {
      setDialog({
        draft: emptyDraft("email"),
        editing: { kind: "field", id: "email" },
      });
      return;
    }
    setDialog({
      draft: emptyDraft(type),
      editing: singleton ? { kind: "field", id: type as FieldId } : null,
    });
  }

  function openEdit(row: DetailKey, type: string, value: string, label: string) {
    const links = socialLinksOf(form);
    const source =
      row.kind === "field"
        ? links.find((item) => String(item.type || "").toLowerCase() === "caption" && String(item.url || "") === row.id)
        : "index" in row
          ? links[row.index]
          : undefined;
    setDialog({
      draft: { ...emptyDraft(type, value, label), showLabel: Boolean(source?.show_label) },
      editing: row,
    });
  }

  function currentFieldValue(type: string) {
    if (type === "name") return form.full_name || "";
    if (type === "designation") return form.designation || "";
    if (type === "company_name") return form.company_name || "";
    if (type === "headline") return form.bio || "";
    if (type === "event") return form.card_title || "";
    if (type === "location") return form.location || "";
    if (type === "hours") return firstSocial(form, "hours")?.url || "";
    if (type === "event_date") return firstSocial(form, "event_date")?.url || "";
    if (type === "phone") return form.phone_number || "";
    if (type === "email") return form.work_email || "";
    if (type === "website") return form.website || "";
    if (type === "address") return form.address || "";
    if (type === "department") return firstSocial(form, "department")?.url || "";
    if (type === "accreditations") return firstSocial(form, "accreditations")?.url || "";
    return "";
  }

  function currentFieldLabel(type: string) {
    if (type === "department") return firstSocial(form, "department")?.label || "";
    if (type === "accreditations") return firstSocial(form, "accreditations")?.label || "";
    if (type === "event_date") return firstSocial(form, "event_date")?.label || "";
    if (type === "hours") return firstSocial(form, "hours")?.label || "";
    const caption = (form.social_links || []).find(
      (row) =>
        String(row.type || "").toLowerCase() === "caption" &&
        String(row.url || "") === type,
    );
    return caption?.label || "";
  }

  function withCaption(key: string, label: string, showLabel = false) {
    const links = socialLinksOf(form).filter(
      (row) =>
        !(
          String(row.type || "").toLowerCase() === "caption" &&
          String(row.url || "") === key
        ),
    );
    if (label.trim()) {
      links.push({ type: "caption", url: key, label: label.trim(), ...(showLabel ? { show_label: true } : {}) });
    }
    return links;
  }

  function closeDialog() {
    setDialog(null);
  }

  function commitDialog() {
    if (!dialog) return;
    const { draft, editing } = dialog;
    const label = draft.label.trim();
    let value = draft.value.trim();
    if (draft.type === "phone" && draft.ext.trim()) {
      value = `${value} x${draft.ext.trim()}`;
    }
    if (["signal", "whatsapp", "telegram"].includes(draft.type)) {
      value = `${getDialCodeForIso(draft.countryIso)} ${value}`.trim();
    } else if (
      !["name", "designation", "department", "company_name", "accreditations", "headline", "event", "location", "hours", "event_date", "phone", "email", "address"].includes(
        draft.type,
      )
    ) {
      value = canonicalizeSocialUrl(draft.type, value);
    }

    if (editing?.kind === "field" || (!editing && ["designation", "department", "company_name", "accreditations", "headline", "event", "location", "hours", "event_date", "phone", "website", "address", "name"].includes(draft.type))) {
      const fieldId = (editing && editing.kind === "field" ? editing.id : draft.type) as FieldId;
      if (draft.type === "phone") {
        patchForm(
          {
            phone_number: value,
            phone_country_code: draft.international
              ? getDialCodeForIso(draft.countryIso)
              : form.phone_country_code,
            social_links: withCaption("phone", label, Boolean(draft.showLabel)),
          },
          true,
        );
        pin("phone");
      } else if (fieldId === "department" || draft.type === "department") {
        patchForm(
          { social_links: upsertSocial(form, "department", value, label) },
          true,
        );
        pin("department");
      } else if (fieldId === "accreditations" || draft.type === "accreditations") {
        patchForm(
          { social_links: upsertSocial(form, "accreditations", value, label) },
          true,
        );
        pin("accreditations");
      } else if (fieldId === "hours" || draft.type === "hours") {
        patchForm(
          { social_links: upsertSocial(form, "hours", value, label) },
          true,
        );
        pin("hours");
      } else if (fieldId === "event_date" || draft.type === "event_date") {
        patchForm(
          { social_links: upsertSocial(form, "event_date", value, label) },
          true,
        );
        pin("event_date");
      } else {
        writeField(fieldId, value, label, Boolean(draft.showLabel));
        if (fieldId !== "name") pin(fieldId);
      }
      closeDialog();
      return;
    }

    if (editing?.kind === "email-extra" || editing?.kind === "social") {
      const links = socialLinksOf(form).map((item, index) =>
        index === editing.index
          ? withShowLabel({ ...item, url: value, ...(label ? { label } : {}) }, Boolean(draft.showLabel && label))
          : item,
      );
      patchForm({ social_links: links }, true);
      closeDialog();
      return;
    }

    patchForm(
      {
        social_links: [
          ...socialLinksOf(form),
          withShowLabel({ type: draft.type, url: value, ...(label ? { label } : {}) }, Boolean(draft.showLabel && label)),
        ],
      },
      true,
    );
    closeDialog();
  }

  function withShowLabel(item: BusinessCard["social_links"][number], show: boolean) {
    const { show_label: _previous, ...rest } = item;
    return show ? { ...rest, show_label: true } : rest;
  }

  function pin(id: FieldId) {
    setPinned((current) => new Set(current).add(id));
  }

  function unpin(id: FieldId) {
    setPinned((current) => {
      const next = new Set(current);
      next.delete(id);
      return next;
    });
  }

  function writeField(id: FieldId, value: string, label = "", showLabel = false) {
    const caption = [
      "designation",
      "company_name",
      "headline",
      "event",
      "location",
      "phone",
      "email",
      "website",
      "address",
    ].includes(id)
      ? { social_links: withCaption(id, label, ["website", "email", "phone", "address"].includes(id) && showLabel) }
      : {};
    if (id === "name") patchForm({ full_name: value }, true);
    else if (id === "designation") patchForm({ designation: value, ...caption }, true);
    else if (id === "company_name") patchForm({ company_name: value, ...caption }, true);
    else if (id === "headline") patchForm({ bio: value, ...caption }, true);
    else if (id === "event") patchForm({ card_title: value, ...caption }, true);
    else if (id === "location") patchForm({ location: value, ...caption }, true);
    else if (id === "phone") patchForm({ phone_number: value, ...caption }, true);
    else if (id === "email") patchForm({ work_email: value, ...caption }, true);
    else if (id === "website") patchForm({ website: value, ...caption }, true);
    else if (id === "address") patchForm({ address: value, ...caption }, true);
  }

  function clearField(id: FieldId) {
    if (id === "department") {
      patchForm({ social_links: removeSocialType(form, "department") }, true);
    } else if (id === "accreditations") {
      patchForm({ social_links: removeSocialType(form, "accreditations") }, true);
    } else if (id === "hours") {
      patchForm({ social_links: removeSocialType(form, "hours") }, true);
    } else if (id === "event_date") {
      patchForm({ social_links: removeSocialType(form, "event_date") }, true);
    } else {
      writeField(id, "");
    }
    unpin(id);
    closeDialog();
  }

  function deleteDetail(row: DetailKey) {
    if (row.kind === "field") {
      clearField(row.id);
      return;
    }
    patchForm(
      {
        social_links: socialLinksOf(form).filter(
          (_, index) => index !== row.index,
        ),
      },
      true,
    );
    closeDialog();
  }

  function closeCropEditor() {
    setCropEditor((current) => {
      if (current?.src.startsWith("blob:")) URL.revokeObjectURL(current.src);
      return null;
    });
  }

  async function onUpload(kind: AssetKind, event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const isLogo = kind === "logo";
    if (
      !file.type.startsWith("image/") &&
      !file.name.toLowerCase().endsWith(".svg")
    ) {
      toast.error("Please choose an image file");
      return;
    }
    if (file.size > (isLogo ? MAX_LOGO_BYTES : MAX_IMAGE_BYTES)) {
      toast.error(isLogo ? "Logo must be 2 MB or smaller" : "Image must be 5 MB or smaller");
      return;
    }
    const aspect = isLogo ? await readImageAspect(file) : undefined;
    const src = URL.createObjectURL(file);
    setCropEditor((current) => {
      if (current?.src.startsWith("blob:")) URL.revokeObjectURL(current.src);
      return { kind, src, aspect };
    });
  }

  async function applyCroppedAsset(file: File) {
    if (!cropEditor) return;
    const kind = cropEditor.kind;
    if (cropEditor.src.startsWith("blob:")) URL.revokeObjectURL(cropEditor.src);
    setCropEditor(null);
    setUploading(kind);
    try {
      const url = await uploadImageToS3(
        workspaceId,
        file,
        kind === "avatar" ? AVATAR_GROUP : kind === "logo" ? LOGO_GROUP : BANNER_GROUP,
      );
      if (kind === "avatar") {
        patchForm({ card_avatar_url: url, avatar_url: url }, true);
      } else if (kind === "logo") {
        patchForm({ company_logo: url }, true);
      } else {
        patchForm({ banner_image_url: url }, true);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(null);
    }
  }

  const avatarUrl = form.card_avatar_url || form.avatar_url || "";
  const coverUrl = form.banner_image_url || "";
  // A default Pana wordmark is not an upload: show the empty slot.
  const logoUrl = isDefaultPanaLogo(form.company_logo) ? "" : form.company_logo || "";
  const showCover = layoutSupportsCoverPhoto(layoutId);
  return (
    <div className="space-y-6">
      <section>
        <h2 className="text-sm font-semibold text-gray-900">Name</h2>
        <Input
          type="text"
          value={form.full_name || ""}
          placeholder="Name on your card"
          autoComplete="name"
          className="mt-3 h-11"
          onKeyDown={(event) => {
            if (event.key === "Enter") event.preventDefault();
          }}
          onChange={(event) => patchForm({ full_name: event.target.value })}
        />
      </section>

      <section>
        <h2 className="text-sm font-semibold text-gray-900">Brand kit</h2>
        <div className={cn("mt-3 grid gap-2", showCover ? "grid-cols-3" : "grid-cols-2")}>
          <AssetTile
            label="Profile photo"
            src={avatarUrl}
            uploading={uploading === "avatar"}
            onPick={() => avatarRef.current?.click()}
            onClear={() =>
              patchForm({ card_avatar_url: "", avatar_url: "" }, true)
            }
          />
          {showCover ? (
            <AssetTile
              label="Cover image"
              src={coverUrl}
              uploading={uploading === "cover"}
              onPick={() => coverRef.current?.click()}
              onClear={() => patchForm({ banner_image_url: "" }, true)}
            />
          ) : null}
          <AssetTile
            label="Company logo"
            src={logoUrl}
            uploading={uploading === "logo"}
            onPick={() => logoRef.current?.click()}
            onClear={() => patchForm({ company_logo: "" }, true)}
          />
        </div>
        <input
          ref={avatarRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(event) => void onUpload("avatar", event)}
        />
        <input
          ref={coverRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(event) => void onUpload("cover", event)}
        />
        <input
          ref={logoRef}
          type="file"
          accept="image/*,.svg"
          className="hidden"
          onChange={(event) => void onUpload("logo", event)}
        />
      </section>

      <section>
        <h2 className="text-sm font-semibold text-gray-900">Details</h2>
        <div className="mt-3 space-y-2">
          {details.map((item) => (
            <div
              key={item.key}
              className="rounded-xl border border-gray-200 bg-white px-3 py-2.5"
            >
              <div className="flex items-center gap-2">
                <DetailIcon icon={item.icon} socialType={item.socialType} />
                <p className="min-w-0 flex-1 truncate text-sm text-gray-900">
                  {item.customLabel ? (
                    <span className="mr-1 text-gray-500">{item.customLabel}</span>
                  ) : null}
                  {item.value.trim() || item.label}
                </p>
                <div className="flex shrink-0 items-center gap-2 text-xs font-medium">
                  {item.deletable ? (
                    <button
                      type="button"
                      className="text-gray-600 underline-offset-2 hover:underline"
                      onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        deleteDetail(item.row);
                      }}
                    >
                      Delete
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="text-gray-900 underline-offset-2 hover:underline"
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      openEdit(
                        item.row,
                        item.type,
                        item.value,
                        item.customLabel || "",
                      );
                    }}
                  >
                    Edit
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section>
        <h2 className="text-sm font-semibold text-gray-900">Add Details</h2>
        <p className="mt-4 text-xs font-medium text-gray-500">Personal</p>
        <div className="mt-2 grid grid-cols-3 gap-2">
          <AddTile
            label="Job title"
            icon={UserRound}
            added={pinned.has("designation") || Boolean(form.designation?.trim())}
            onClick={() => openAdd("designation")}
          />
          <AddTile
            label={eventLayout ? "I'm interested in" : "Department"}
            icon={Users}
            added={
              pinned.has("department") ||
              Boolean(firstSocial(form, "department")?.url)
            }
            onClick={() => openAdd("department")}
          />
          <AddTile
            label={eventLayout ? "Second title" : "Company name"}
            icon={Building2}
            added={
              pinned.has("company_name") || Boolean(form.company_name?.trim())
            }
            onClick={() => openAdd("company_name")}
          />
          <AddTile
            label={eventLayout ? "Looking to meet" : "Accreditations"}
            icon={Award}
            added={
              pinned.has("accreditations") ||
              Boolean(firstSocial(form, "accreditations")?.url)
            }
            onClick={() => openAdd("accreditations")}
          />
          <AddTile
            label={eventLayout ? "Footer line" : "Headline"}
            icon={Heading}
            added={pinned.has("headline") || Boolean(form.bio?.trim())}
            onClick={() => openAdd("headline")}
          />
          <AddTile
            label={eventLayout ? "Event" : "Badge"}
            icon={Calendar}
            added={pinned.has("event") || Boolean(form.card_title?.trim())}
            onClick={() => openAdd("event")}
          />
          <AddTile
            label="Location"
            icon={MapPin}
            added={pinned.has("location") || Boolean(form.location?.trim())}
            onClick={() => openAdd("location")}
          />
          <AddTile
            label="Working hours"
            icon={Clock}
            added={pinned.has("hours") || Boolean(firstSocial(form, "hours")?.url)}
            onClick={() => openAdd("hours")}
          />
          {eventLayout ? (
            <AddTile
              label="Dates"
              icon={Calendar}
              added={
                pinned.has("event_date") ||
                Boolean(firstSocial(form, "event_date")?.url)
              }
              onClick={() => openAdd("event_date")}
            />
          ) : null}
        </div>

        <p className="mt-5 text-xs font-medium text-gray-500">General</p>
        <div className="mt-2 grid grid-cols-3 gap-2">
          <AddTile
            label="Phone number"
            icon={Phone}
            added={pinned.has("phone") || Boolean(form.phone_number?.trim())}
            onClick={() => openAdd("phone")}
          />
          <AddTile
            label="Email"
            icon={Mail}
            added={emailCount > 0}
            count={emailCount}
            onClick={() => openAdd("email")}
          />
          <AddTile
            label="Website"
            icon={Globe}
            added={pinned.has("website") || Boolean(form.website?.trim())}
            onClick={() => openAdd("website")}
          />
          <AddTile
            label="Address"
            icon={MapPin}
            added={pinned.has("address") || Boolean(form.address?.trim())}
            onClick={() => openAdd("address")}
          />
          <AddTile
            label="Link"
            icon={LinkIcon}
            onClick={() => openAdd("link")}
          />
        </div>

        <p className="mt-5 text-xs font-medium text-gray-500">Social</p>
        <div className="mt-2 grid grid-cols-3 gap-2">
          {SOCIAL_ADD_TYPES.map((type) => {
            const added = extraLinks.some(
              ({ row }) => String(row.type || "").toLowerCase() === type,
            );
            return (
              <AddTile
                key={type}
                label={type === "twitter" ? "X" : type === "cashapp" ? "Cash App" : labelForSocialType(type)}
                socialType={type}
                added={added}
                onClick={() => openAdd(type)}
              />
            );
          })}
        </div>
      </section>

      <ProfilePictureEditor
        open={Boolean(cropEditor)}
        imageSrc={cropEditor?.src || ""}
        title={cropEditor ? ASSET_CROP[cropEditor.kind].title : undefined}
        aspect={
          cropEditor
            ? cropEditor.aspect ?? ASSET_CROP[cropEditor.kind].aspect
            : undefined
        }
        cropShape={cropEditor ? ASSET_CROP[cropEditor.kind].cropShape : undefined}
        outputType={cropEditor ? ASSET_CROP[cropEditor.kind].outputType : undefined}
        filePrefix={cropEditor ? ASSET_CROP[cropEditor.kind].filePrefix : undefined}
        onCancel={closeCropEditor}
        onApply={applyCroppedAsset}
      />

      <IndividualCardDetailDialog
        open={Boolean(dialog)}
        draft={dialog?.draft || null}
        canDelete={
          !(dialog?.editing?.kind === "field" && dialog.editing.id === "name")
        }
        onDraftChange={(patch) =>
          setDialog((current) =>
            current ? { ...current, draft: { ...current.draft, ...patch } } : current,
          )
        }
        onDone={commitDialog}
        onCancel={closeDialog}
        onDelete={() => {
          if (dialog?.editing) deleteDetail(dialog.editing);
          else closeDialog();
        }}
      />
    </div>
  );
}

function DetailIcon({
  icon,
  socialType,
}: {
  icon: string;
  socialType?: string;
}) {
  const className = "h-4 w-4 shrink-0 text-gray-700";
  if (icon === "social") {
    return <SocialLinkIcon type={socialType || "link"} className={className} />;
  }
  if (icon === "name") return <User className={className} />;
  if (icon === "designation") return <UserRound className={className} />;
  if (icon === "department") return <Users className={className} />;
  if (icon === "company") return <Building2 className={className} />;
  if (icon === "accreditations") return <Award className={className} />;
  if (icon === "headline") return <Heading className={className} />;
  if (icon === "phone") return <Phone className={className} />;
  if (icon === "email") return <Mail className={className} />;
  if (icon === "website") return <Globe className={className} />;
  return <MapPin className={className} />;
}

function AssetTile({
  label,
  src,
  uploading,
  onPick,
  onClear,
}: {
  label: string;
  src: string;
  uploading: boolean;
  onPick: () => void;
  onClear: () => void;
}) {
  return (
    <div className="min-w-0">
      <p className="mb-1.5 truncate text-xs font-medium text-gray-900">{label}</p>
      <button
        type="button"
        onClick={onPick}
        disabled={uploading}
        className="relative flex h-[72px] w-full items-center justify-center overflow-hidden rounded-xl border border-gray-200 bg-gray-100 text-gray-500 hover:bg-gray-50"
      >
        {src ? (
          <img src={src} alt="" className="h-full w-full object-cover" />
        ) : (
          <span className="flex flex-col items-center gap-0.5 px-1 text-center">
            {uploading ? (
              <span className="text-[11px]">Uploading…</span>
            ) : (
              <>
                <Plus className="h-4 w-4" />
                <span className="text-[10px] leading-tight">{label}</span>
              </>
            )}
          </span>
        )}
        {src ? (
          <span
            role="button"
            tabIndex={0}
            className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-white/90 text-gray-700"
            onClick={(event) => {
              event.stopPropagation();
              onClear();
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                event.stopPropagation();
                onClear();
              }
            }}
          >
            <X className="h-3 w-3" />
          </span>
        ) : (
          <ImagePlus className="sr-only" />
        )}
      </button>
    </div>
  );
}

function AddTile({
  label,
  icon: Icon,
  socialType,
  added,
  count,
  onClick,
}: {
  label: string;
  icon?: typeof User;
  socialType?: string;
  added?: boolean;
  count?: number;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      data-card-add-tile=""
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onClick();
      }}
      className={cn(
        "relative flex h-[72px] flex-col items-center justify-center gap-1 rounded-xl border px-1 text-center",
        added
          ? "border-gray-200 bg-gray-100 text-gray-700"
          : "border-gray-200 bg-white text-gray-800 hover:bg-gray-50",
      )}
    >
      {added && !(typeof count === "number" && count > 0) ? (
        <Check className="absolute right-1.5 top-1.5 h-3.5 w-3.5 text-gray-500" />
      ) : null}
      {typeof count === "number" && count > 0 ? (
        <span className="absolute right-1.5 top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-gray-900 px-1 text-[10px] text-white">
          {count}
        </span>
      ) : null}
      {socialType ? (
        <SocialLinkIcon type={socialType} className="h-4 w-4 text-gray-800" />
      ) : Icon ? (
        <Icon className="h-4 w-4" />
      ) : null}
      <span className="text-[11px] leading-tight">{label}</span>
    </button>
  );
}
