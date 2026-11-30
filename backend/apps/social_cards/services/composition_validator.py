"""Validate Composition JSON v1."""

from __future__ import annotations

FONT_SIZE_RANGE = (12, 120)
CANVAS_SIZES = frozenset({"1080x1080", "1080x1920", "1920x1080", "1200x628"})
VALID_PRIMITIVE_TYPES = frozenset({"Stack", "Layer", "Spacer", "Grid"})

# Canonical 110 — keep in sync with frontend catalog/registry.ts
VALID_COMPONENT_IDS = frozenset(
    {
        "CardCanvas1080",
        "CardCanvasLink",
        "CardCanvasStory",
        "FramePhotoHero",
        "FrameCinematicDark",
        "FrameLightClean",
        "FrameSoftPink",
        "FrameDarkGradient",
        "BgPhotoFullBleed",
        "BgGradientBottomDark",
        "BgGradientTopWhite",
        "BgWarmOverlay",
        "BgBokehOrbs",
        "BgWavePattern",
        "BgDotGridLight",
        "BgRadialAccent",
        "BgSplitDiagonal",
        "BgLightStreak",
        "BgAuroraGradient",
        "BgMeshGradient",
        "BgAccentGradient",
        "BgSolidColor",
        "BgCinematicDark",
        "BgDarkGradient",
        "BgNoiseTexture",
        "BrandRowDark",
        "BrandRowLight",
        "LogoMarkGradient",
        "LogoMarkSolid",
        "EyebrowText",
        "EventNameHero",
        "DecorBadgeCorner",
        "SponsorRowFooter",
        "HeadlineHeroDark",
        "HeadlineHeroLight",
        "HeadlineXL",
        "HeadlineLG",
        "HeadlineAccent",
        "SubheadDark",
        "SubheadLight",
        "BodyText",
        "QuoteLarge",
        "FooterNote",
        "MetaLabel",
        "TaglinePill",
        "CaptionText",
        "SessionTypeBadge",
        "CtaBottomLeft",
        "CtaBottomCenter",
        "CtaBottomRight",
        "CtaGhost",
        "CtaGradient",
        "CtaUrgentOrange",
        "CtaWithArrow",
        "CtaPrimary",
        "CtaSecondary",
        "CtaFloating",
        "MetaRowCalendar",
        "MetaRowLocation",
        "MetaRowStack",
        "MetaRowTime",
        "MetaRowDivider",
        "MetaIconRow",
        "IconCalendar",
        "IconLocation",
        "IconClock",
        "IconUsers",
        "IconQuote",
        "HeadshotHero",
        "AvatarWithRing",
        "AvatarCircleMD",
        "AvatarCircleSM",
        "SpeakerNameTitle",
        "SpeakerRowHorizontal",
        "SpeakerGrid2x2",
        "SpeakerGrid3x3",
        "VenuePinGraphic",
        "PhotoStrip",
        "ImageFrame",
        "VideoThumbnail",
        "MapEmbed",
        "CountdownRing",
        "CountdownBoxRow",
        "CountdownUnitLabel",
        "UrgencyBadge",
        "StatPill",
        "StatPillRow",
        "StatLine",
        "StatNumber",
        "PrizeHighlightBlock",
        "ProgressBar",
        "CountdownNumberHuge",
        "CountdownLabel",
        "BulletCheckList",
        "BulletCheckItem",
        "AgendaTimeline",
        "AgendaDayRow",
        "NumberBadge",
        "FaqList",
        "FaqAccordionRow",
        "SponsorLogoGrid",
        "SponsorLogoCell",
        "VenueAddressBlock",
        "TicketTierCard",
        "WorkshopCard",
        "PanelCard",
        "ContentDivider",
        "AccentDivider",
        "DecorCornerGlow",
        "DecorGiftBox3D",
        "DiagonalLineSet",
        "WarmTintOverlay",
        "ConfettiOverlay",
        "DateFormatter",
    }
)


def validate_composition(data: dict) -> list[str]:
    """Return validation errors. Empty list means valid."""
    errors: list[str] = []

    if not isinstance(data, dict):
        return ["composition must be an object"]

    if data.get("version") != 1:
        errors.append("version must be 1")

    canvas = data.get("canvas")
    if not isinstance(canvas, dict):
        errors.append("canvas must be an object")
    else:
        size = canvas.get("size")
        if size not in CANVAS_SIZES:
            errors.append(f"canvas.size must be one of {sorted(CANVAS_SIZES)}, got {size!r}")

    tree = data.get("tree")
    if not isinstance(tree, dict):
        errors.append("tree must be an object")
        return errors

    def walk(node: dict, path: str) -> None:
        has_type = "type" in node and node.get("type")
        has_comp = "component" in node and node.get("component")

        if has_type and has_comp:
            errors.append(f"{path}: cannot have both 'type' and 'component'")
            return

        if has_type:
            if node["type"] not in VALID_PRIMITIVE_TYPES:
                errors.append(f"{path}.type: unknown primitive {node['type']!r}")
            children = node.get("children")
            if children is not None and not isinstance(children, list):
                errors.append(f"{path}.children must be a list")
            else:
                for i, child in enumerate(children or []):
                    if isinstance(child, dict):
                        walk(child, f"{path}.children[{i}]")
                    else:
                        errors.append(f"{path}.children[{i}] must be an object")
        elif has_comp:
            comp = node["component"]
            if comp not in VALID_COMPONENT_IDS:
                errors.append(f"{path}.component: unknown {comp!r}")
            props = node.get("props")
            if isinstance(props, dict):
                fs = props.get("fontSize")
                if fs is not None:
                    try:
                        fs_num = float(fs)
                    except (TypeError, ValueError):
                        errors.append(f"{path}.props.fontSize must be a number")
                    else:
                        if not (FONT_SIZE_RANGE[0] <= fs_num <= FONT_SIZE_RANGE[1]):
                            errors.append(
                                f"{path}.props.fontSize {fs} out of range {FONT_SIZE_RANGE}"
                            )
        else:
            errors.append(f"{path}: must have 'type' or 'component'")

    walk(tree, "tree")
    return errors
