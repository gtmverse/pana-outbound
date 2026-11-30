import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/router";
import {
  ArrowLeft,
  ImageIcon,
  LayoutTemplate,
  Palette,
  PenLine,
  Plus,
  Redo2,
  Share,
  Undo2,
  X,
} from "lucide-react";
import toast from "react-hot-toast";
import { SignatureArt } from "@/components/email-signature/SignatureArt";
import { SignatureInstallDialog } from "@/components/email-signature/SignatureInstallDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { BusinessCard } from "@/components/business-cards/types";
import {
  DEFAULT_SIGNATURE_LAYOUT_ID,
  brixLayoutById,
  resolveBrixLayoutId,
  signatureContentFromCard,
  signatureSocialUrl,
} from "@/lib/emailSignatureLayouts";
import { SignatureLayoutsPanel } from "@/components/email-signature/SignatureLayoutsPanel";
import {
  buildFullSignatureHtml,
  buildSignatureLayoutPlainText,
} from "@/lib/emailSignatureHtml";
import {
  uploadSignatureLogo,
  uploadSignatureProfilePhoto,
  uploadSignatureQr,
} from "@/lib/signatureImageUpload";
import {
  signatureBannerById,
  signatureBannerPaint,
  type SignatureBannerColors,
  type SignatureBannerField,
} from "@/lib/signatureBanners";
import {
  DEFAULT_SIGNATURE_PALETTE,
  signatureColors,
  signaturePaletteById,
  type SignaturePaletteTokens,
} from "@/lib/signaturePalettes";
import {
  SignatureBannerFields,
  SignatureBannersPanel,
} from "@/components/email-signature/SignatureBannersPanel";
import { SignaturePalettesPanel } from "@/components/email-signature/SignaturePalettesPanel";
import { SIGNATURE_GALLERY_SAMPLE } from "@/lib/signatureGallerySample";
import {
  createSignatureId,
  loadSignatureDesign,
  loadSignatureDesigns,
  saveSignatureDesign,
} from "@/lib/signatureStorage";
import apiClient from "@/lib/apiClient";
import { cn } from "@/lib/utils";
import { workspacePath } from "@/lib/workspacePath";

type EditorNav = "signature" | "palettes" | "layouts" | "banners";
type DetailTab = "signature" | "banner";

type EditorSnapshot = {
  layoutId: string;
  paletteId: string;
  paletteColors: SignaturePaletteTokens | null;
  bannerId: string | null;
  signatureName: string;
  fullName: string;
  designation: string;
  phone: string;
  email: string;
  website: string;
  tagline: string;
  tagline2: string;
  companyName: string;
  address: string;
  instagram: string;
  x: string;
  facebook: string;
  linkedin: string;
  photoUrl: string;
  logoUrl: string;
  qrUrl: string;
  inlineBannerHeadline: string;
  inlineBannerSubline: string;
  inlineBannerDetail: string;
  inlineBannerCta: string;
  inlineBannerLink: string;
  bannerBackground: string;
  bannerAccent: string;
};

const NAV: { id: EditorNav; label: string; icon: typeof PenLine }[] = [
  { id: "signature", label: "Signature", icon: PenLine },
  { id: "palettes", label: "Palettes", icon: Palette },
  { id: "layouts", label: "Layouts", icon: LayoutTemplate },
  { id: "banners", label: "Banners", icon: ImageIcon },
];

function readPhoto(card: BusinessCard | null) {
  return card?.card_avatar_url?.trim() || card?.avatar_url?.trim() || "";
}

export function IndividualEmailSignatureEditor({
  workspaceId,
  layoutId: initialLayoutId,
  card,
  cardUrl,
  emailFallback,
  userId,
  signatureId,
  startFresh = false,
}: {
  workspaceId?: string;
  layoutId?: string;
  card: BusinessCard | null;
  cardUrl: string;
  emailFallback?: string;
  userId?: string;
  signatureId?: string;
  startFresh?: boolean;
}) {
  const router = useRouter();
  const stored =
    !startFresh && workspaceId
      ? loadSignatureDesign(workspaceId, userId, signatureId)
      : null;
  const signatureIdRef = useRef(stored?.id || createSignatureId());

  const [nav, setNav] = useState<EditorNav>("signature");
  const [detailTab, setDetailTab] = useState<DetailTab>("signature");
  const [layoutId, setLayoutId] = useState(() =>
    resolveBrixLayoutId(
      initialLayoutId || stored?.layoutId || DEFAULT_SIGNATURE_LAYOUT_ID,
    ),
  );
  const [paletteId, setPaletteId] = useState(
    stored?.paletteId || DEFAULT_SIGNATURE_PALETTE.id,
  );
  const [paletteColors, setPaletteColors] = useState<SignaturePaletteTokens | null>(
    stored?.paletteColors ?? null,
  );
  const [bannerId, setBannerId] = useState<string | null>(stored?.bannerId ?? null);
  const [signatureName, setSignatureName] = useState(
    stored?.signatureName || "My signature",
  );
  const [fullName, setFullName] = useState(
    stored?.fullName || SIGNATURE_GALLERY_SAMPLE.fullName,
  );
  const [designation, setDesignation] = useState(
    stored?.designation || SIGNATURE_GALLERY_SAMPLE.designation,
  );
  const [phone, setPhone] = useState(stored?.phone || SIGNATURE_GALLERY_SAMPLE.phone);
  const [email, setEmail] = useState(stored?.email || SIGNATURE_GALLERY_SAMPLE.email);
  const [website, setWebsite] = useState(
    stored?.website || SIGNATURE_GALLERY_SAMPLE.websiteLabel,
  );
  const [tagline, setTagline] = useState(stored?.tagline ?? SIGNATURE_GALLERY_SAMPLE.tagline);
  const [tagline2, setTagline2] = useState(
    stored?.tagline2 ?? SIGNATURE_GALLERY_SAMPLE.tagline2,
  );
  const [companyName, setCompanyName] = useState(
    stored?.companyName ?? SIGNATURE_GALLERY_SAMPLE.companyName,
  );
  const [address, setAddress] = useState(stored?.address ?? SIGNATURE_GALLERY_SAMPLE.address);
  const [instagram, setInstagram] = useState(stored?.instagram || "");
  const [xUrl, setXUrl] = useState(stored?.x || "");
  const [facebook, setFacebook] = useState(stored?.facebook || "");
  const [linkedin, setLinkedin] = useState(stored?.linkedin || "");
  const [photoUrl, setPhotoUrl] = useState(stored?.photoUrl || "");
  const [logoUrl, setLogoUrl] = useState(stored?.logoUrl || "");
  const [qrUrl, setQrUrl] = useState(stored?.qrUrl || "");
  const [previewZoom, setPreviewZoom] = useState(1);
  const previewZoomRef = useRef(1);
  const previewCanvasRef = useRef<HTMLDivElement>(null);
  const initialBanner = signatureBannerById(stored?.bannerId);
  const [inlineBannerHeadline, setInlineBannerHeadline] = useState(
    stored?.inlineBannerHeadline || initialBanner?.headline || "",
  );
  const [inlineBannerSubline, setInlineBannerSubline] = useState(
    stored?.inlineBannerSubline || initialBanner?.subline || "",
  );
  const [inlineBannerDetail, setInlineBannerDetail] = useState(
    stored?.inlineBannerDetail || initialBanner?.detail || "",
  );
  const [inlineBannerCta, setInlineBannerCta] = useState(
    stored?.inlineBannerCta || initialBanner?.cta || "",
  );
  const [inlineBannerLink, setInlineBannerLink] = useState(
    stored?.inlineBannerLink || "",
  );
  const [bannerBackground, setBannerBackground] = useState(stored?.bannerBackground || "");
  const [bannerAccent, setBannerAccent] = useState(stored?.bannerAccent || "");
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadingQr, setUploadingQr] = useState(false);
  const [installOpen, setInstallOpen] = useState(false);
  const [installHtml, setInstallHtml] = useState("");
  const [installPlain, setInstallPlain] = useState("");
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  const photoInputRef = useRef<HTMLInputElement>(null);
  const logoInputRef = useRef<HTMLInputElement>(null);
  const qrInputRef = useRef<HTMLInputElement>(null);
  const lastQueryLayoutRef = useRef<string | undefined>(initialLayoutId);
  const skipHistoryRef = useRef(false);
  const historyRef = useRef<{ past: string[]; future: string[] }>({
    past: [],
    future: [],
  });
  const historyTimerRef = useRef<number | null>(null);
  const pendingSnapshotRef = useRef<string | null>(null);
  const stateRef = useRef<EditorSnapshot | null>(null);
  const hydratedContactRef = useRef(false);

  useEffect(() => {
    if (hydratedContactRef.current) return;
    hydratedContactRef.current = true;
    skipHistoryRef.current = true;
    const base = signatureContentFromCard(card, { cardUrl, emailFallback });
    const sample = SIGNATURE_GALLERY_SAMPLE;
    setFullName(stored?.fullName ?? (base.fullName || sample.fullName));
    setDesignation(stored?.designation ?? (base.designation || sample.designation));
    setPhone(stored?.phone ?? (base.phone || sample.phone));
    setEmail(stored?.email ?? (base.email || emailFallback || sample.email));
    setWebsite(stored?.website ?? (base.websiteLabel || sample.websiteLabel));
    setTagline(stored?.tagline ?? (base.tagline || sample.tagline));
    setTagline2(stored?.tagline2 ?? sample.tagline2);
    setCompanyName(stored?.companyName ?? (base.companyName || sample.companyName));
    setAddress(stored?.address ?? (base.address || sample.address));
    setInstagram(stored?.instagram || base.socials.instagram);
    setXUrl(stored?.x || base.socials.x);
    setFacebook(stored?.facebook || base.socials.facebook);
    setLinkedin(stored?.linkedin || base.socials.linkedin);
    setPhotoUrl(stored?.photoUrl || readPhoto(card));
    setLogoUrl(stored?.logoUrl || base.logoUrl || sample.logoUrl);
    skipHistoryRef.current = false;
  }, [card, cardUrl, emailFallback, stored]);

  useEffect(() => {
    if (!initialLayoutId) return;
    if (lastQueryLayoutRef.current === initialLayoutId) return;
    lastQueryLayoutRef.current = initialLayoutId;
    setLayoutId(resolveBrixLayoutId(initialLayoutId));
  }, [initialLayoutId]);

  const snapshot = useCallback((): EditorSnapshot => {
    return {
      layoutId,
      paletteId,
      paletteColors,
      bannerId,
      signatureName,
      fullName,
      designation,
      phone,
      email,
      website,
      tagline,
      tagline2,
      companyName,
      address,
      instagram,
      x: xUrl,
      facebook,
      linkedin,
      photoUrl,
      logoUrl,
      qrUrl,
      inlineBannerHeadline,
      inlineBannerSubline,
      inlineBannerDetail,
      inlineBannerCta,
      inlineBannerLink,
      bannerBackground,
      bannerAccent,
    };
  }, [
    layoutId,
    paletteId,
    paletteColors,
    bannerId,
    signatureName,
    fullName,
    designation,
    phone,
    email,
    website,
    tagline,
    tagline2,
    companyName,
    address,
    instagram,
    xUrl,
    facebook,
    linkedin,
    photoUrl,
    logoUrl,
    qrUrl,
    inlineBannerHeadline,
    inlineBannerSubline,
    inlineBannerDetail,
    inlineBannerCta,
    inlineBannerLink,
    bannerBackground,
    bannerAccent,
  ]);

  stateRef.current = snapshot();

  const syncHistoryButtons = useCallback(() => {
    setCanUndo(historyRef.current.past.length > 0);
    setCanRedo(historyRef.current.future.length > 0);
  }, []);

  const applySnapshot = useCallback((raw: string) => {
    const parsed = JSON.parse(raw) as EditorSnapshot;
    skipHistoryRef.current = true;
    setLayoutId(parsed.layoutId);
    setPaletteId(parsed.paletteId);
    setPaletteColors(parsed.paletteColors ?? null);
    setBannerId(parsed.bannerId);
    setSignatureName(parsed.signatureName);
    setFullName(parsed.fullName);
    setDesignation(parsed.designation);
    setPhone(parsed.phone);
    setEmail(parsed.email);
    setWebsite(parsed.website);
    setTagline(parsed.tagline || "");
    setTagline2(parsed.tagline2 || "");
    setCompanyName(parsed.companyName || "");
    setAddress(parsed.address || "");
    setInstagram(parsed.instagram || "");
    setXUrl(parsed.x || "");
    setFacebook(parsed.facebook || "");
    setLinkedin(parsed.linkedin || "");
    setPhotoUrl(parsed.photoUrl);
    setLogoUrl(parsed.logoUrl || "");
    setQrUrl(parsed.qrUrl || "");
    setInlineBannerHeadline(parsed.inlineBannerHeadline || "");
    setInlineBannerSubline(parsed.inlineBannerSubline || "");
    setInlineBannerDetail(parsed.inlineBannerDetail || "");
    setInlineBannerCta(parsed.inlineBannerCta || "");
    setInlineBannerLink(parsed.inlineBannerLink || "");
    setBannerBackground(parsed.bannerBackground || "");
    setBannerAccent(parsed.bannerAccent || "");
    skipHistoryRef.current = false;
  }, []);

  const pushHistory = useCallback(
    (immediate = false) => {
      if (skipHistoryRef.current || !stateRef.current) return;
      const serialized = JSON.stringify(stateRef.current);
      if (!pendingSnapshotRef.current) pendingSnapshotRef.current = serialized;

      const flush = () => {
        const pending = pendingSnapshotRef.current;
        pendingSnapshotRef.current = null;
        historyTimerRef.current = null;
        if (!pending) return;
        const last = historyRef.current.past[historyRef.current.past.length - 1];
        if (last === pending) return;
        historyRef.current.past.push(pending);
        if (historyRef.current.past.length > 60) historyRef.current.past.shift();
        historyRef.current.future = [];
        syncHistoryButtons();
      };

      if (historyTimerRef.current) {
        window.clearTimeout(historyTimerRef.current);
        historyTimerRef.current = null;
      }
      if (immediate) {
        flush();
        return;
      }
      historyTimerRef.current = window.setTimeout(flush, 400);
    },
    [syncHistoryButtons],
  );

  function undo() {
    if (historyTimerRef.current) {
      window.clearTimeout(historyTimerRef.current);
      historyTimerRef.current = null;
    }
    if (pendingSnapshotRef.current) pushHistory(true);
    const past = historyRef.current.past;
    if (!past.length || !stateRef.current) return;
    const current = JSON.stringify(stateRef.current);
    const prev = past.pop();
    if (!prev) return;
    historyRef.current.future.push(current);
    applySnapshot(prev);
    syncHistoryButtons();
  }

  function redo() {
    const future = historyRef.current.future;
    if (!future.length || !stateRef.current) return;
    const current = JSON.stringify(stateRef.current);
    const next = future.pop();
    if (!next) return;
    historyRef.current.past.push(current);
    applySnapshot(next);
    syncHistoryButtons();
  }

  const baseContent = useMemo(
    () => signatureContentFromCard(card, { cardUrl, emailFallback }),
    [card, cardUrl, emailFallback],
  );

  const content = useMemo(
    () => ({
      ...baseContent,
      fullName,
      designation,
      phone,
      email,
      photoUrl,
      logoUrl,
      qrUrl,
      websiteLabel: website,
      websiteHref: website.startsWith("http")
        ? website
        : website
          ? `https://${website}`
          : cardUrl,
      tagline,
      tagline2,
      companyName,
      address,
      socials: {
        instagram: signatureSocialUrl(instagram, "instagram"),
        x: signatureSocialUrl(xUrl, "x"),
        facebook: signatureSocialUrl(facebook, "facebook"),
        linkedin: signatureSocialUrl(linkedin, "linkedin"),
      },
    }),
    [
      baseContent,
      fullName,
      designation,
      phone,
      email,
      website,
      tagline,
      tagline2,
      companyName,
      address,
      instagram,
      xUrl,
      facebook,
      linkedin,
      photoUrl,
      logoUrl,
      qrUrl,
      cardUrl,
    ],
  );

  const palette = signaturePaletteById(paletteId);
  const colors = signatureColors(paletteId, paletteColors);
  const banner = signatureBannerById(bannerId);
  const previewHeight =
    (brixLayoutById(layoutId)?.height ?? 210) + (banner ? banner.height + 12 : 0);

  useEffect(() => {
    const node = previewCanvasRef.current;
    if (!node) return;

    const applyZoom = (next: number) => {
      const clamped = Math.min(2.5, Math.max(0.4, next));
      previewZoomRef.current = clamped;
      setPreviewZoom(clamped);
    };

    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      applyZoom(previewZoomRef.current * Math.exp(-event.deltaY * 0.01));
    };

    let gestureBase = 1;
    const onGestureStart = (event: Event) => {
      event.preventDefault();
      gestureBase = previewZoomRef.current;
    };
    const onGestureChange = (event: Event) => {
      event.preventDefault();
      const scale = (event as Event & { scale?: number }).scale ?? 1;
      applyZoom(gestureBase * scale);
    };

    node.addEventListener("wheel", onWheel, { passive: false });
    node.addEventListener("gesturestart", onGestureStart, { passive: false });
    node.addEventListener("gesturechange", onGestureChange, { passive: false });
    return () => {
      node.removeEventListener("wheel", onWheel);
      node.removeEventListener("gesturestart", onGestureStart);
      node.removeEventListener("gesturechange", onGestureChange);
    };
  }, []);

  const [activeCardField, setActiveCardField] = useState<string | null>(null);
  const [cursorIndex, setCursorIndex] = useState<number | null>(null);

  const persist = useCallback(() => {
    if (!workspaceId) return;
    saveSignatureDesign(
      workspaceId,
      {
        id: signatureIdRef.current,
        layoutId,
        paletteId,
        paletteColors,
        bannerId,
        signatureName,
        inlineBannerHeadline,
        inlineBannerSubline,
        inlineBannerDetail,
        inlineBannerCta,
        inlineBannerLink,
        bannerBackground,
        bannerAccent,
        fullName,
        designation,
        phone,
        email,
        website,
        tagline,
        tagline2,
        companyName,
        address,
        photoUrl,
        logoUrl,
        instagram,
        x: xUrl,
        facebook,
        linkedin,
        qrUrl,
      },
      userId,
    );
  }, [
    workspaceId,
    layoutId,
    paletteId,
    paletteColors,
    bannerId,
    signatureName,
    fullName,
    designation,
    phone,
    email,
    website,
    photoUrl,
    logoUrl,
    inlineBannerHeadline,
    inlineBannerSubline,
    inlineBannerDetail,
    inlineBannerCta,
    inlineBannerLink,
    bannerBackground,
    bannerAccent,
    tagline,
    tagline2,
    companyName,
    address,
    instagram,
    xUrl,
    facebook,
    linkedin,
    qrUrl,
    userId,
  ]);

  useEffect(() => {
    if (!startFresh || stored?.signatureName || !workspaceId) return;
    const count = loadSignatureDesigns(workspaceId, userId).length;
    if (count > 0) setSignatureName(`Signature ${count + 1}`);
  }, [startFresh, stored?.signatureName, workspaceId, userId]);

  const syncedNewUrlRef = useRef(false);
  const persistReadyRef = useRef(false);

  useEffect(() => {
    if (!persistReadyRef.current) {
      persistReadyRef.current = true;
      return;
    }
    persist();
  }, [persist]);

  useEffect(() => {
    if (!startFresh || syncedNewUrlRef.current || !workspaceId) return;
    syncedNewUrlRef.current = true;
    const nextQuery = { ...router.query, id: signatureIdRef.current };
    delete nextQuery.new;
    void router.replace({ pathname: router.pathname, query: nextQuery }, undefined, {
      shallow: true,
    });
  }, [startFresh, workspaceId, router]);

  async function saveCardMedia(next: { photo?: string; logo?: string }) {
    if (!card?.id) return;
    const payload = {
      full_name: card.full_name || fullName,
      designation: card.designation || designation,
      company_name: card.company_name || "",
      phone_country_code: card.phone_country_code || "+1",
      phone_number: card.phone_number || "",
      work_email: card.work_email || email,
      layout_id: card.layout_id,
      card_avatar_url: (next.photo ?? photoUrl).split("?")[0],
      company_logo: (next.logo ?? logoUrl).split("?")[0],
    };
    await apiClient.saveOwnBusinessCard(payload, true);
  }

  async function onPhotoSelected(file: File | undefined) {
    if (!file || !workspaceId) return;
    setUploadingPhoto(true);
    try {
      const url = await uploadSignatureProfilePhoto(workspaceId, file);
      pushHistory(true);
      setPhotoUrl(url);
      await saveCardMedia({ photo: url });
      toast.success("Profile photo updated");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not upload photo");
    } finally {
      setUploadingPhoto(false);
    }
  }

  async function onQrSelected(file: File | undefined) {
    if (!file || !workspaceId) return;
    setUploadingQr(true);
    try {
      const url = await uploadSignatureQr(workspaceId, file);
      pushHistory(true);
      setQrUrl(url);
      toast.success("QR code updated");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not upload QR code");
    } finally {
      setUploadingQr(false);
    }
  }

  async function onLogoSelected(file: File | undefined) {
    if (!file || !workspaceId) return;
    setUploadingLogo(true);
    try {
      const url = await uploadSignatureLogo(workspaceId, file);
      pushHistory(true);
      setLogoUrl(url);
      await saveCardMedia({ logo: url });
      toast.success("Logo updated");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not upload logo");
    } finally {
      setUploadingLogo(false);
    }
  }

  function openInstall() {
    const html = buildFullSignatureHtml({
      layoutId: resolveBrixLayoutId(layoutId),
      content,
      paletteId,
      palette: colors,
      bannerId,
      bannerHeadline: inlineBannerHeadline,
      bannerSubline: inlineBannerSubline,
      bannerDetail: inlineBannerDetail,
      bannerCta: inlineBannerCta,
      bannerLink: inlineBannerLink,
      bannerColors: banner
        ? {
            background: bannerBackground || banner.background,
            accent: bannerAccent || banner.accent,
          }
        : null,
    });
    const plain = buildSignatureLayoutPlainText(content);
    setInstallHtml(html);
    setInstallPlain(plain);
    setInstallOpen(true);
  }

  function finishEditing() {
    persist();
    toast.success("Signature saved");
  }

  function patchField<T extends keyof EditorSnapshot>(
    key: T,
    value: EditorSnapshot[T],
    immediate = false,
  ) {
    if (!skipHistoryRef.current) pushHistory(immediate);
    switch (key) {
      case "layoutId":
        setLayoutId(value as string);
        break;
      case "paletteId":
        setPaletteId(value as string);
        setPaletteColors(null);
        break;
      case "paletteColors":
        setPaletteColors(value as SignaturePaletteTokens | null);
        break;
      case "bannerId":
        setBannerId(value as string | null);
        break;
      case "signatureName":
        setSignatureName(value as string);
        break;
      case "fullName":
        setFullName(value as string);
        break;
      case "designation":
        setDesignation(value as string);
        break;
      case "phone":
        setPhone(value as string);
        break;
      case "email":
        setEmail(value as string);
        break;
      case "website":
        setWebsite(value as string);
        break;
      case "tagline":
        setTagline(value as string);
        break;
      case "tagline2":
        setTagline2(value as string);
        break;
      case "companyName":
        setCompanyName(value as string);
        break;
      case "address":
        setAddress(value as string);
        break;
      case "instagram":
        setInstagram(value as string);
        break;
      case "x":
        setXUrl(value as string);
        break;
      case "facebook":
        setFacebook(value as string);
        break;
      case "linkedin":
        setLinkedin(value as string);
        break;
      case "photoUrl":
        setPhotoUrl(value as string);
        break;
      case "logoUrl":
        setLogoUrl(value as string);
        break;
      case "qrUrl":
        setQrUrl(value as string);
        break;
      case "inlineBannerHeadline":
        setInlineBannerHeadline(value as string);
        break;
      case "inlineBannerSubline":
        setInlineBannerSubline(value as string);
        break;
      case "inlineBannerDetail":
        setInlineBannerDetail(value as string);
        break;
      case "inlineBannerCta":
        setInlineBannerCta(value as string);
        break;
      case "inlineBannerLink":
        setInlineBannerLink(value as string);
        break;
      case "bannerBackground":
        setBannerBackground(value as string);
        break;
      case "bannerAccent":
        setBannerAccent(value as string);
        break;
      default:
        break;
    }
  }

  const handleSelectFieldFromCard = useCallback((fieldKey: string) => {
    setActiveCardField(fieldKey);
    setCursorIndex(null);
    setNav("signature");
    setDetailTab("signature");
    setTimeout(() => {
      const el = document.getElementById(`field-${fieldKey}`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }, 60);
  }, []);

  const handleSelectMediaFromCard = useCallback(
    (mediaKey: "photoUrl" | "logoUrl" | "qrUrl") => {
      setActiveCardField(mediaKey);
      setCursorIndex(null);
      setNav("signature");
      setDetailTab("signature");
      if (mediaKey === "photoUrl") {
        photoInputRef.current?.click();
      } else if (mediaKey === "logoUrl") {
        logoInputRef.current?.click();
      } else if (mediaKey === "qrUrl") {
        qrInputRef.current?.click();
      }
    },
    [],
  );

  const handleCardFieldChange = useCallback(
    (fieldKey: string, value: string) => {
      const key = fieldKey === "websiteLabel" ? "website" : fieldKey;
      patchField(key as keyof EditorSnapshot, value as any);
    },
    [patchField],
  );

  const renderOptions = useMemo(
    () => ({
      palette: colors,
      banner,
      bannerHeadline: inlineBannerHeadline,
      bannerSubline: inlineBannerSubline,
      bannerDetail: inlineBannerDetail,
      bannerCta: inlineBannerCta,
      bannerLink: inlineBannerLink || undefined,
      bannerColors: banner
        ? signatureBannerPaint(banner, {
            background: bannerBackground || undefined,
            accent: bannerAccent || undefined,
          })
        : null,
      editable: true,
      activeField: activeCardField,
      cursorIndex,
      onSelectField: handleSelectFieldFromCard,
      onChangeField: handleCardFieldChange,
      onSelectMedia: handleSelectMediaFromCard,
    }),
    [
      colors,
      banner,
      inlineBannerHeadline,
      inlineBannerSubline,
      inlineBannerDetail,
      inlineBannerCta,
      inlineBannerLink,
      bannerBackground,
      bannerAccent,
      activeCardField,
      cursorIndex,
      handleSelectFieldFromCard,
      handleCardFieldChange,
      handleSelectMediaFromCard,
    ],
  );

  const bannerCopy = {
    headline: inlineBannerHeadline,
    subline: inlineBannerSubline,
    detail: inlineBannerDetail,
    cta: inlineBannerCta,
  };

  function selectBanner(id: string | null) {
    if (id === bannerId) return;
    patchField("bannerId", id, true);
    const next = signatureBannerById(id);
    if (!next) return;
    patchField("inlineBannerHeadline", next.headline, true);
    patchField("inlineBannerSubline", next.subline, true);
    patchField("inlineBannerDetail", next.detail, true);
    patchField("inlineBannerCta", next.cta, true);
    patchField("bannerBackground", "", true);
    patchField("bannerAccent", "", true);
  }

  function editBannerColors(next: SignatureBannerColors) {
    patchField("bannerBackground", next.background);
    patchField("bannerAccent", next.accent);
  }

  function editBannerCopy(key: SignatureBannerField, value: string) {
    if (key === "headline") patchField("inlineBannerHeadline", value);
    else if (key === "subline") patchField("inlineBannerSubline", value);
    else if (key === "detail") patchField("inlineBannerDetail", value);
    else patchField("inlineBannerCta", value);
  }

  return (
    <TooltipProvider>
      <div className="flex h-full min-h-0 flex-col bg-white">
        <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-gray-200 px-4">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8 shrink-0"
              onClick={() => {
                if (!workspaceId) return;
                router.push(workspacePath(workspaceId, "/email-signature"));
              }}
            >
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <h1 className="truncate text-sm font-semibold text-gray-900">
              {signatureName}
            </h1>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8"
                  disabled={!canUndo}
                  onClick={undo}
                  aria-label="Undo"
                >
                  <Undo2 className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Undo</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8"
                  disabled={!canRedo}
                  onClick={redo}
                  aria-label="Redo"
                >
                  <Redo2 className="h-4 w-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Redo</TooltipContent>
            </Tooltip>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="ml-1 gap-1.5"
              onClick={openInstall}
            >
              <Share className="h-4 w-4" />
              Share
            </Button>
            <Button type="button" size="sm" onClick={finishEditing}>
              Done editing
            </Button>
          </div>
        </header>

        <div className="flex min-h-0 flex-1 overflow-hidden">
          <nav className="hidden h-full w-16 shrink-0 flex-col items-center gap-1 overflow-y-auto border-r border-gray-200 py-3 lg:flex">
            {NAV.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  title={item.label}
                  onClick={() => setNav(item.id)}
                  className={cn(
                    "flex h-10 w-10 items-center justify-center rounded-lg",
                    nav === item.id
                      ? "bg-gray-100 text-gray-900"
                      : "text-gray-500 hover:bg-gray-50",
                  )}
                >
                  <Icon className="h-4 w-4" />
                </button>
              );
            })}
          </nav>

          <aside
            className="flex h-full min-h-0 w-full shrink-0 flex-col space-y-6 overflow-y-auto border-t border-gray-200 bg-white px-6 py-8 pb-16 lg:w-[400px] lg:min-w-[400px] lg:border-r lg:border-t-0 [scrollbar-gutter:stable] [&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-gray-300 [&::-webkit-scrollbar-track]:bg-transparent"
            style={{
              boxShadow:
                "rgba(16, 24, 40, 0.03) 0px 8px 8px -4px, rgba(16, 24, 40, 0.08) 0px 20px 24px -4px",
            }}
          >
            <div className="flex gap-1 rounded-lg border border-gray-200 bg-gray-50 p-0.5 lg:hidden">
              {NAV.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setNav(item.id)}
                  className={cn(
                    "flex-1 rounded-md py-1.5 text-xs font-medium",
                    nav === item.id ? "bg-white text-gray-900 shadow-sm" : "text-gray-500",
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {nav === "signature" ? (
              <>
                <div className="flex gap-1 rounded-lg border border-gray-200 bg-gray-50 p-0.5">
                  {(["signature", "banner"] as DetailTab[]).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setDetailTab(tab)}
                      className={cn(
                        "flex-1 rounded-md py-2 text-sm font-medium capitalize",
                        detailTab === tab
                          ? "bg-white text-gray-900 shadow-sm"
                          : "text-gray-500",
                      )}
                    >
                      {tab}
                    </button>
                  ))}
                </div>
                {detailTab === "signature" ? (
                  <div className="space-y-4">
                    <Field
                      id="field-signatureName"
                      label="Signature name"
                      value={signatureName}
                      onChange={(v) => patchField("signatureName", v)}
                      active={activeCardField === "signatureName"}
                      onCursorChange={setCursorIndex}
                      onFieldFocus={() => setActiveCardField("signatureName")}
                    />
                    <ImageUploadField
                      id="field-photoUrl"
                      label="Profile photo"
                      src={photoUrl}
                      uploading={uploadingPhoto}
                      disabled={!workspaceId}
                      emptyLabel="Upload photo"
                      fit="cover"
                      active={activeCardField === "photoUrl"}
                      onPick={() => photoInputRef.current?.click()}
                      onClear={() => {
                        pushHistory(true);
                        setPhotoUrl("");
                        void saveCardMedia({ photo: "" });
                      }}
                    />
                    <input
                      ref={photoInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        void onPhotoSelected(e.target.files?.[0]);
                        e.target.value = "";
                      }}
                    />
                    <Field
                      id="field-fullName"
                      label="Name"
                      value={fullName}
                      onChange={(v) => patchField("fullName", v)}
                      active={activeCardField === "fullName"}
                      onCursorChange={setCursorIndex}
                      onFieldFocus={() => setActiveCardField("fullName")}
                    />
                    <Field
                      id="field-designation"
                      label="Job title"
                      value={designation}
                      onChange={(v) => patchField("designation", v)}
                      active={activeCardField === "designation"}
                      onCursorChange={setCursorIndex}
                      onFieldFocus={() => setActiveCardField("designation")}
                    />
                    <Field
                      id="field-companyName"
                      label="Company"
                      value={companyName}
                      onChange={(v) => patchField("companyName", v)}
                      active={activeCardField === "companyName"}
                      onCursorChange={setCursorIndex}
                      onFieldFocus={() => setActiveCardField("companyName")}
                    />
                    <Field
                      id="field-address"
                      label="Address"
                      value={address}
                      onChange={(v) => patchField("address", v)}
                      active={activeCardField === "address"}
                      onCursorChange={setCursorIndex}
                      onFieldFocus={() => setActiveCardField("address")}
                    />
                    <Field
                      id="field-phone"
                      label="Phone number"
                      value={phone}
                      onChange={(v) => patchField("phone", v)}
                      active={activeCardField === "phone"}
                      onCursorChange={setCursorIndex}
                      onFieldFocus={() => setActiveCardField("phone")}
                    />
                    <Field
                      id="field-email"
                      label="Email address"
                      value={email}
                      onChange={(v) => patchField("email", v)}
                      active={activeCardField === "email"}
                      onCursorChange={setCursorIndex}
                      onFieldFocus={() => setActiveCardField("email")}
                    />
                    <Field
                      id="field-website"
                      label="Website"
                      value={website}
                      onChange={(v) => patchField("website", v)}
                      active={activeCardField === "website" || activeCardField === "websiteLabel"}
                      onCursorChange={setCursorIndex}
                      onFieldFocus={() => setActiveCardField("website")}
                    />
                    <Field
                      id="field-instagram"
                      label="Instagram"
                      value={instagram}
                      onChange={(v) => patchField("instagram", v)}
                      active={activeCardField === "instagram"}
                      onCursorChange={setCursorIndex}
                      onFieldFocus={() => setActiveCardField("instagram")}
                    />
                    <Field
                      id="field-x"
                      label="X"
                      value={xUrl}
                      onChange={(v) => patchField("x", v)}
                      active={activeCardField === "x"}
                      onCursorChange={setCursorIndex}
                      onFieldFocus={() => setActiveCardField("x")}
                    />
                    <Field
                      id="field-facebook"
                      label="Facebook"
                      value={facebook}
                      onChange={(v) => patchField("facebook", v)}
                      active={activeCardField === "facebook"}
                      onCursorChange={setCursorIndex}
                      onFieldFocus={() => setActiveCardField("facebook")}
                    />
                    <Field
                      id="field-linkedin"
                      label="LinkedIn"
                      value={linkedin}
                      onChange={(v) => patchField("linkedin", v)}
                      active={activeCardField === "linkedin"}
                      onCursorChange={setCursorIndex}
                      onFieldFocus={() => setActiveCardField("linkedin")}
                    />
                    <Field
                      id="field-tagline"
                      label="Line 1"
                      value={tagline}
                      onChange={(v) => patchField("tagline", v)}
                      active={activeCardField === "tagline"}
                      onCursorChange={setCursorIndex}
                      onFieldFocus={() => setActiveCardField("tagline")}
                    />
                    <Field
                      id="field-tagline2"
                      label="Line 2"
                      value={tagline2}
                      onChange={(v) => patchField("tagline2", v)}
                      active={activeCardField === "tagline2"}
                      onCursorChange={setCursorIndex}
                      onFieldFocus={() => setActiveCardField("tagline2")}
                    />
                    <ImageUploadField
                      id="field-qrUrl"
                      label="QR code"
                      src={qrUrl}
                      uploading={uploadingQr}
                      disabled={!workspaceId}
                      emptyLabel="Upload QR code"
                      fit="contain"
                      active={activeCardField === "qrUrl"}
                      onPick={() => qrInputRef.current?.click()}
                      onClear={() => {
                        pushHistory(true);
                        setQrUrl("");
                      }}
                    />
                    <input
                      ref={qrInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        void onQrSelected(e.target.files?.[0]);
                        e.target.value = "";
                      }}
                    />
                    <ImageUploadField
                      id="field-logoUrl"
                      label="Logo"
                      src={logoUrl}
                      uploading={uploadingLogo}
                      disabled={!workspaceId}
                      emptyLabel="Upload logo"
                      fit="contain"
                      active={activeCardField === "logoUrl"}
                      onPick={() => logoInputRef.current?.click()}
                      onClear={() => {
                        pushHistory(true);
                        setLogoUrl("");
                        void saveCardMedia({ logo: "" });
                      }}
                    />
                    <input
                      ref={logoInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        void onLogoSelected(e.target.files?.[0]);
                        e.target.value = "";
                      }}
                    />
                  </div>
                ) : (
                  <SignatureBannerFields
                    bannerId={bannerId}
                    copy={bannerCopy}
                    link={inlineBannerLink}
                    onCopy={editBannerCopy}
                    onLink={(value) => patchField("inlineBannerLink", value)}
                  />
                )}
              </>
            ) : null}

            {nav === "palettes" ? (
              <SignaturePalettesPanel
                paletteId={paletteId}
                colors={colors}
                custom={Boolean(paletteColors)}
                onSelect={(id) => patchField("paletteId", id, true)}
                onColorsChange={(next) => patchField("paletteColors", next)}
              />
            ) : null}

            {nav === "layouts" ? (
              <SignatureLayoutsPanel
                layoutId={layoutId}
                content={content}
                palette={palette.colors}
                onSelect={(id) => {
                  patchField("layoutId", id, true);
                }}
              />
            ) : null}

            {nav === "banners" ? (
              <SignatureBannersPanel
                bannerId={bannerId}
                colors={
                  banner
                    ? {
                        background: bannerBackground || banner.background,
                        accent: bannerAccent || banner.accent,
                      }
                    : null
                }
                onSelect={selectBanner}
                onColors={editBannerColors}
              />
            ) : null}
          </aside>

          <section className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            <p className="pointer-events-none absolute left-6 top-6 z-10 text-xs font-medium uppercase tracking-wide text-gray-500">
              Preview
            </p>
            <div
              ref={previewCanvasRef}
              className="relative min-h-0 flex-1 overflow-auto"
              style={{ background: "#f6f3ee" }}
              onDoubleClick={() => {
                previewZoomRef.current = 1;
                setPreviewZoom(1);
              }}
            >
              <div className="flex min-h-full min-w-full items-center justify-center p-10">
                <div
                  className="flex shrink-0 items-center justify-center"
                  style={{
                    width: Math.ceil(560 * previewZoom),
                    height: Math.ceil(previewHeight * previewZoom),
                  }}
                >
                  <div
                    style={{
                      transform: `scale(${previewZoom})`,
                      transformOrigin: "center center",
                    }}
                  >
                    <SignatureArt
                      layoutId={layoutId}
                      content={content}
                      options={renderOptions}
                    />
                  </div>
                </div>
              </div>
            </div>
          </section>
        </div>

        <SignatureInstallDialog
          open={installOpen}
          onOpenChange={setInstallOpen}
          html={installHtml}
          plain={installPlain}
          onMySignatures={() => {
            setInstallOpen(false);
            if (!workspaceId) return;
            router.push(workspacePath(workspaceId, "/email-signature?tab=mine"));
          }}
        />
      </div>
    </TooltipProvider>
  );
}

function Field({
  id,
  label,
  value,
  onChange,
  active,
  onCursorChange,
  onFieldFocus,
}: {
  id?: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  active?: boolean;
  onCursorChange?: (idx: number | null) => void;
  onFieldFocus?: () => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);

  const sync = useCallback(
    (el?: HTMLInputElement | null) => {
      const target = el || inputRef.current;
      if (!target) return;
      try {
        const start = target.selectionStart;
        if (typeof start === "number") {
          onCursorChange?.(start);
        }
      } catch {
        // Some input types don't support selectionStart
      }
    },
    [onCursorChange],
  );

  const syncDelayed = useCallback(
    (el?: HTMLInputElement | null) => {
      const target = el || inputRef.current;
      if (!target) return;
      sync(target);
      setTimeout(() => sync(target), 0);
      requestAnimationFrame(() => sync(target));
    },
    [sync],
  );

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;

    const onSelectionChange = () => {
      if (document.activeElement === el) {
        sync(el);
      }
    };

    document.addEventListener("selectionchange", onSelectionChange);
    return () => {
      document.removeEventListener("selectionchange", onSelectionChange);
    };
  }, [sync]);

  return (
    <div className="space-y-1.5" id={id ? `${id}-container` : undefined}>
      <Label htmlFor={id} className="text-sm font-medium text-gray-700">{label}</Label>
      <Input
        ref={inputRef}
        id={id}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          syncDelayed(e.target);
        }}
        onFocus={(e) => {
          onFieldFocus?.();
          syncDelayed(e.target);
        }}
        onClick={(e) => syncDelayed(e.currentTarget)}
        onKeyUp={(e) => syncDelayed(e.currentTarget)}
        onKeyDown={(e) => syncDelayed(e.currentTarget)}
        onSelect={(e) => syncDelayed(e.currentTarget)}
        className={cn(
          "h-10 transition-all",
          active && "ring-1 ring-blue-500 border-blue-500",
        )}
      />
    </div>
  );
}

function ImageUploadField({
  id,
  label,
  src,
  uploading,
  disabled,
  emptyLabel,
  fit,
  onPick,
  onClear,
  active,
}: {
  id?: string;
  label: string;
  src: string;
  uploading: boolean;
  disabled?: boolean;
  emptyLabel: string;
  fit: "cover" | "contain";
  onPick: () => void;
  onClear: () => void;
  active?: boolean;
}) {
  return (
    <div className="space-y-1.5" id={id ? `${id}-container` : undefined}>
      <Label className="text-sm font-medium text-gray-700">{label}</Label>
      <button
        id={id}
        type="button"
        disabled={disabled || uploading}
        onClick={onPick}
        className={cn(
          "relative flex h-24 w-full items-center justify-center overflow-hidden rounded-xl border border-dashed border-gray-300 bg-gray-50 hover:bg-gray-100/80 disabled:opacity-60 transition-all",
          active && "ring-1 ring-blue-500 border-blue-500",
        )}
      >
        {src ? (
          <img
            src={src}
            alt=""
            className={fit === "contain" ? "h-full w-full object-contain p-3" : "h-full w-full object-cover"}
          />
        ) : (
          <span className="flex flex-col items-center gap-1 text-gray-500">
            <Plus className="h-5 w-5" />
            <span className="text-xs">{uploading ? "Uploading…" : emptyLabel}</span>
          </span>
        )}
        {src && !uploading ? (
          <span
            role="button"
            tabIndex={0}
            className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-white shadow"
            onClick={(e) => {
              e.stopPropagation();
              onClear();
            }}
          >
            <X className="h-3.5 w-3.5" />
          </span>
        ) : null}
      </button>
    </div>
  );
}
