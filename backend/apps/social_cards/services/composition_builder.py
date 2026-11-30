"""Build Composition JSON v1 from content fields and card templates."""

from __future__ import annotations

from .prompt_image import (
    DEFAULT_CROWD_IMAGE_PROMPT,
    inject_image_requests,
    prompt_wants_gradient_background,
    prompt_wants_photo_background,
    prompt_wants_solid_background,
    sync_accent_from_prompt,
)
from .color_resolver import resolve_accent_color, resolve_solid_background_color
from .networking_layout import networking_recipe_from_prompt
from .card_template_resolver import (
    default_eyebrow_for_template,
    parse_countdown_days,
    parse_countdown_label,
    parse_progress_percent,
    parse_ticket_price,
    resolve_agenda_items,
    resolve_faq_items,
    resolve_speaker_items,
    resolve_sponsor_names,
    resolve_stat_pill_items,
    template_id_from_prompt,
)


def _canvas_size(export_size: str | None) -> str:
    allowed = {"1080x1080", "1080x1920", "1920x1080", "1200x628"}
    if export_size in allowed:
        return export_size
    return "1080x1080"


def _text_block(
    *,
    headline: str,
    subheadline: str,
    cta_label: str,
    accent: str,
    align: str,
    cta_component: str,
) -> list[dict]:
    text_align = "center" if align == "center" else "left"
    return [
        {
            "id": "headline",
            "component": "HeadlineHeroLight",
            "props": {
                "text": headline,
                "fontSize": 60,
                "color": "#0f172a",
                "textAlign": text_align,
            },
        },
        {
            "id": "subhead",
            "component": "SubheadLight",
            "props": {"text": subheadline, "textAlign": text_align},
        },
        {
            "id": "cta",
            "component": cta_component,
            "props": {
                "label": cta_label,
                "backgroundColor": accent,
            },
        },
    ]


def build_photo_hero_composition(
    *,
    headline: str = "Join 2,000+ SaaS Leaders",
    subheadline: str = "Network with founders, operators, and investors.",
    cta_label: str = "Register Now",
    accent: str = "#7c3aed",
    export_size: str = "1080x1080",
    photo_asset_id: str = "img_bg_1",
    use_event_cover: bool = False,
    image_prompt: str | None = None,
) -> dict:
    """Crowd photo hero — uses AI image_requests (no bundled stock photo)."""
    photo_src = "$asset:event_cover" if use_event_cover else f"$asset:{photo_asset_id}"
    assets: dict = {}
    image_requests: list[dict] = []
    if use_event_cover:
        pass
    elif image_prompt:
        image_requests = [
            {
                "id": photo_asset_id,
                "role": "background",
                "prompt": image_prompt,
                "size": "1024x1024",
            }
        ]

    return {
        "version": 1,
        "canvas": {
            "size": _canvas_size(export_size),
            "radius": 24,
            "backgroundColor": "#ffffff",
        },
        "theme": {
            "accent": accent,
            "fontFamily": "ui-sans-serif, system-ui, sans-serif",
            "palette": {
                "ink": "#0f172a",
                "inkMuted": "#475569",
                "surface": "#ffffff",
            },
        },
        "assets": assets,
        "image_requests": image_requests,
        "tree": {
            "id": "root",
            "type": "Layer",
            "props": {"fill": True},
            "children": [
                {
                    "id": "bg_photo",
                    "component": "BgPhotoFullBleed",
                    "props": {
                        "src": photo_src,
                        "objectPosition": "center 62%",
                    },
                },
                {
                    "id": "bg_overlay",
                    "component": "BgGradientBottomDark",
                    "props": {"opacity": 0.85},
                },
                {
                    "id": "content",
                    "type": "Stack",
                    "props": {
                        "direction": "column",
                        "justify": "space-between",
                        "fill": True,
                        "padding": "56px 60px 64px",
                    },
                    "children": [
                        {
                            "id": "brand",
                            "component": "BrandRowLight",
                            "props": {
                                "bind:eventName": "event.name",
                                "bind:accent": "event.accent_hex",
                            },
                        },
                        {"id": "spacer", "type": "Spacer", "props": {"flex": 1}},
                        {
                            "id": "bottom",
                            "type": "Stack",
                            "props": {"direction": "column", "gap": 24},
                            "children": _text_block(
                                headline=headline,
                                subheadline=subheadline,
                                cta_label=cta_label,
                                accent=accent,
                                align="left",
                                cta_component="CtaBottomLeft",
                            ),
                        },
                    ],
                },
            ],
        },
    }


def build_solid_center_composition(
    *,
    headline: str,
    subheadline: str,
    cta_label: str,
    accent: str,
    fill_color: str = "#ffffff",
    export_size: str = "1080x1080",
) -> dict:
    """Clean solid card — centered copy, no photo."""
    return {
        "version": 1,
        "canvas": {
            "size": _canvas_size(export_size),
            "radius": 24,
            "backgroundColor": fill_color,
        },
        "theme": {
            "accent": accent,
            "fontFamily": "ui-sans-serif, system-ui, sans-serif",
            "palette": {
                "ink": "#0f172a",
                "inkMuted": "#475569",
                "surface": "#ffffff",
            },
        },
        "assets": {},
        "image_requests": [],
        "tree": {
            "id": "root",
            "type": "Layer",
            "props": {"fill": True},
            "children": [
                {
                    "id": "bg_solid",
                    "component": "BgSolidColor",
                    "props": {"backgroundColor": fill_color},
                },
                {
                    "id": "content",
                    "type": "Stack",
                    "props": {
                        "direction": "column",
                        "gap": 32,
                        "fill": True,
                        "padding": "72px 64px",
                        "align": "center",
                        "justify": "center",
                    },
                    "children": [
                        {
                            "id": "brand",
                            "component": "BrandRowLight",
                            "props": {
                                "bind:eventName": "event.name",
                                "bind:accent": "event.accent_hex",
                            },
                        },
                        *_text_block(
                            headline=headline,
                            subheadline=subheadline,
                            cta_label=cta_label,
                            accent=accent,
                            align="center",
                            cta_component="CtaBottomCenter",
                        ),
                    ],
                },
            ],
        },
    }


def build_solid_left_composition(
    *,
    headline: str,
    subheadline: str,
    cta_label: str,
    accent: str,
    fill_color: str = "#ffffff",
    export_size: str = "1080x1080",
) -> dict:
    """Solid color background — left-aligned hero, no photo."""
    return {
        "version": 1,
        "canvas": {
            "size": _canvas_size(export_size),
            "radius": 24,
            "backgroundColor": fill_color,
        },
        "theme": {
            "accent": accent,
            "fontFamily": "ui-sans-serif, system-ui, sans-serif",
            "palette": {
                "ink": "#0f172a",
                "inkMuted": "#475569",
                "surface": fill_color,
            },
        },
        "assets": {},
        "image_requests": [],
        "tree": {
            "id": "root",
            "type": "Layer",
            "props": {"fill": True},
            "children": [
                {
                    "id": "bg_solid",
                    "component": "BgSolidColor",
                    "props": {"backgroundColor": fill_color},
                },
                {
                    "id": "content",
                    "type": "Stack",
                    "props": {
                        "direction": "column",
                        "justify": "space-between",
                        "fill": True,
                        "padding": "56px 60px 64px",
                    },
                    "children": [
                        {
                            "id": "brand",
                            "component": "BrandRowLight",
                            "props": {
                                "bind:eventName": "event.name",
                                "bind:accent": "event.accent_hex",
                            },
                        },
                        {"id": "spacer", "type": "Spacer", "props": {"flex": 1}},
                        {
                            "id": "bottom",
                            "type": "Stack",
                            "props": {"direction": "column", "gap": 24},
                            "children": _text_block(
                                headline=headline,
                                subheadline=subheadline,
                                cta_label=cta_label,
                                accent=accent,
                                align="left",
                                cta_component="CtaBottomLeft",
                            ),
                        },
                    ],
                },
            ],
        },
    }


def build_gradient_center_composition(
    *,
    headline: str,
    subheadline: str,
    cta_label: str,
    accent: str,
    export_size: str = "1080x1080",
) -> dict:
    """Soft accent gradient — centered copy, no photo."""
    return {
        "version": 1,
        "canvas": {
            "size": _canvas_size(export_size),
            "radius": 24,
            "backgroundColor": "#ffffff",
        },
        "theme": {
            "accent": accent,
            "fontFamily": "ui-sans-serif, system-ui, sans-serif",
            "palette": {
                "ink": "#0f172a",
                "inkMuted": "#475569",
                "surface": "#ffffff",
            },
        },
        "assets": {},
        "image_requests": [],
        "tree": {
            "id": "root",
            "type": "Layer",
            "props": {"fill": True},
            "children": [
                {
                    "id": "bg_gradient",
                    "component": "BgAccentGradient",
                    "props": {"accent": accent, "variant": "bold"},
                },
                {
                    "id": "content",
                    "type": "Stack",
                    "props": {
                        "direction": "column",
                        "gap": 32,
                        "fill": True,
                        "padding": "72px 64px",
                        "align": "center",
                        "justify": "center",
                    },
                    "children": [
                        {
                            "id": "brand",
                            "component": "BrandRowLight",
                            "props": {
                                "bind:eventName": "event.name",
                                "bind:accent": "event.accent_hex",
                            },
                        },
                        *_text_block(
                            headline=headline,
                            subheadline=subheadline,
                            cta_label=cta_label,
                            accent=accent,
                            align="center",
                            cta_component="CtaBottomCenter",
                        ),
                    ],
                },
            ],
        },
    }


def build_gradient_left_composition(
    *,
    headline: str,
    subheadline: str,
    cta_label: str,
    accent: str,
    export_size: str = "1080x1080",
) -> dict:
    """Purple/white accent gradient — photo-hero layout, no crowd photo."""
    return {
        "version": 1,
        "canvas": {
            "size": _canvas_size(export_size),
            "radius": 24,
            "backgroundColor": "#ffffff",
        },
        "theme": {
            "accent": accent,
            "fontFamily": "ui-sans-serif, system-ui, sans-serif",
            "palette": {
                "ink": "#0f172a",
                "inkMuted": "#475569",
                "surface": "#ffffff",
            },
        },
        "assets": {},
        "image_requests": [],
        "tree": {
            "id": "root",
            "type": "Layer",
            "props": {"fill": True},
            "children": [
                {
                    "id": "bg_gradient",
                    "component": "BgAccentGradient",
                    "props": {"accent": accent, "variant": "bold"},
                },
                {
                    "id": "content",
                    "type": "Stack",
                    "props": {
                        "direction": "column",
                        "justify": "space-between",
                        "fill": True,
                        "padding": "56px 60px 64px",
                    },
                    "children": [
                        {
                            "id": "brand",
                            "component": "BrandRowLight",
                            "props": {
                                "bind:eventName": "event.name",
                                "bind:accent": "event.accent_hex",
                            },
                        },
                        {"id": "spacer", "type": "Spacer", "props": {"flex": 1}},
                        {
                            "id": "bottom",
                            "type": "Stack",
                            "props": {"direction": "column", "gap": 24},
                            "children": _text_block(
                                headline=headline,
                                subheadline=subheadline,
                                cta_label=cta_label,
                                accent=accent,
                                align="left",
                                cta_component="CtaBottomLeft",
                            ),
                        },
                    ],
                },
            ],
        },
    }


def build_countdown_composition(
    *,
    subheadline: str,
    cta_label: str,
    accent: str,
    countdown_days: str = "3",
    countdown_label: str = "DAYS LEFT",
    export_size: str = "1080x1080",
) -> dict:
    """Cinematic dark countdown card with glowing ring."""
    return {
        "version": 1,
        "canvas": {
            "size": _canvas_size(export_size),
            "radius": 24,
            "backgroundColor": "#0a0f1e",
        },
        "theme": {
            "accent": accent,
            "fontFamily": "ui-sans-serif, system-ui, sans-serif",
            "palette": {
                "ink": "#ffffff",
                "inkMuted": "rgba(255,255,255,0.88)",
                "surface": "#0f172a",
            },
        },
        "assets": {},
        "image_requests": [],
        "tree": {
            "id": "root",
            "type": "Layer",
            "props": {"fill": True},
            "children": [
                {
                    "id": "bg_dark",
                    "component": "BgCinematicDark",
                    "props": {"accent": accent},
                },
                {
                    "id": "content",
                    "type": "Stack",
                    "props": {
                        "direction": "column",
                        "fill": True,
                        "padding": "64px 72px 72px",
                        "align": "center",
                    },
                    "children": [
                        {
                            "id": "brand",
                            "component": "BrandRowDark",
                            "props": {
                                "bind:eventName": "event.name",
                                "bind:accent": "event.accent_hex",
                            },
                        },
                        {"id": "spacer_top", "type": "Spacer", "props": {"flex": 1}},
                        {
                            "id": "hero",
                            "type": "Stack",
                            "props": {"direction": "column", "align": "center", "gap": 28},
                            "children": [
                                {
                                    "id": "ring",
                                    "component": "CountdownRing",
                                    "props": {
                                        "value": countdown_days,
                                        "label": countdown_label,
                                        "accent": accent,
                                    },
                                },
                                {
                                    "id": "until",
                                    "component": "SubheadDark",
                                    "props": {
                                        "text": subheadline,
                                        "textAlign": "center",
                                        "color": "rgba(255,255,255,0.9)",
                                    },
                                },
                                {
                                    "id": "divider",
                                    "component": "AccentDivider",
                                    "props": {"color": "rgba(255,255,255,0.2)", "width": 120},
                                },
                                {
                                    "id": "dates",
                                    "component": "MetaIconRow",
                                    "props": {
                                        "icon": "calendar",
                                        "bind:text": "event.dates",
                                    },
                                },
                                {
                                    "id": "location",
                                    "component": "MetaIconRow",
                                    "props": {
                                        "icon": "pin",
                                        "bind:text": "event.location",
                                    },
                                },
                            ],
                        },
                        {"id": "spacer_bottom", "type": "Spacer", "props": {"flex": 1}},
                        {
                            "id": "cta",
                            "component": "CtaBottomCenter",
                            "props": {
                                "label": cta_label,
                                "backgroundColor": accent,
                            },
                        },
                    ],
                },
            ],
        },
    }


def build_speakers_lineup_composition(
    *,
    headline: str,
    subheadline: str,
    cta_label: str,
    accent: str,
    speakers: list[dict],
    footer_note: str = "& many more!",
    export_size: str = "1080x1080",
) -> dict:
    """Light card with horizontal speaker avatar row."""
    return {
        "version": 1,
        "canvas": {
            "size": _canvas_size(export_size),
            "radius": 24,
            "backgroundColor": "#ffffff",
        },
        "theme": {
            "accent": accent,
            "fontFamily": "ui-sans-serif, system-ui, sans-serif",
            "palette": {
                "ink": "#1f2937",
                "inkMuted": "#4b5563",
                "surface": "#ffffff",
            },
        },
        "assets": {},
        "image_requests": [],
        "tree": {
            "id": "root",
            "type": "Layer",
            "props": {"fill": True},
            "children": [
                {
                    "id": "bg",
                    "component": "BgSolidColor",
                    "props": {"backgroundColor": "#ffffff"},
                },
                {
                    "id": "content",
                    "type": "Stack",
                    "props": {
                        "direction": "column",
                        "fill": True,
                        "padding": "56px 64px 64px",
                        "justify": "space-between",
                    },
                    "children": [
                        {
                            "id": "top",
                            "type": "Stack",
                            "props": {"direction": "column", "gap": 16},
                            "children": [
                                {
                                    "id": "brand",
                                    "component": "BrandRowLight",
                                    "props": {
                                        "bind:eventName": "event.name",
                                        "bind:accent": "event.accent_hex",
                                    },
                                },
                                {
                                    "id": "headline",
                                    "component": "HeadlineLG",
                                    "props": {
                                        "text": headline,
                                        "color": accent,
                                        "textAlign": "left",
                                    },
                                },
                                {
                                    "id": "subhead",
                                    "component": "SubheadLight",
                                    "props": {"text": subheadline, "textAlign": "left"},
                                },
                                {
                                    "id": "speakers",
                                    "component": "SpeakerGrid2x2",
                                    "props": {"items": speakers, "accent": accent},
                                },
                                {
                                    "id": "footer",
                                    "component": "FooterNote",
                                    "props": {"text": footer_note},
                                },
                            ],
                        },
                        {
                            "id": "cta",
                            "component": "CtaBottomLeft",
                            "props": {
                                "label": cta_label,
                                "backgroundColor": accent,
                            },
                        },
                    ],
                },
            ],
        },
    }


def _dark_card_shell(*, accent: str, export_size: str) -> dict:
    return {
        "version": 1,
        "canvas": {
            "size": _canvas_size(export_size),
            "radius": 24,
            "backgroundColor": "#0f172a",
        },
        "theme": {
            "accent": accent,
            "fontFamily": "ui-sans-serif, system-ui, sans-serif",
            "palette": {
                "ink": "#ffffff",
                "inkMuted": "rgba(255,255,255,0.85)",
                "surface": "#0f172a",
            },
        },
        "assets": {},
        "image_requests": [],
    }


def build_announcement_composition(
    *,
    headline: str,
    subheadline: str,
    cta_label: str,
    accent: str,
    eyebrow: str = "SAVE THE DATE",
    stat_line: str = "",
    export_size: str = "1080x1080",
) -> dict:
    """Dark hero announcement / save-the-date card."""
    comp = _dark_card_shell(accent=accent, export_size=export_size)
    hero_children = [
        {
            "id": "eyebrow",
            "component": "EyebrowText",
            "props": {"text": eyebrow, "color": accent},
        },
        {
            "id": "headline",
            "component": "HeadlineHeroDark",
            "props": {"text": headline, "fontSize": 72, "color": "#ffffff"},
        },
    ]
    if subheadline:
        hero_children.append(
            {
                "id": "subhead",
                "component": "SubheadDark",
                "props": {"text": subheadline},
            }
        )
    hero_children.extend(
        [
            {
                "id": "dates",
                "component": "MetaIconRow",
                "props": {"icon": "calendar", "bind:text": "event.dates"},
            },
        ]
    )
    if stat_line:
        hero_children.append(
            {
                "id": "stat",
                "component": "StatLine",
                "props": {"text": stat_line, "color": "rgba(255,255,255,0.75)"},
            }
        )

    comp["tree"] = {
        "id": "root",
        "type": "Layer",
        "props": {"fill": True},
        "children": [
            {"id": "bg", "component": "BgDarkGradient", "props": {"accent": accent}},
            {
                "id": "content",
                "type": "Stack",
                "props": {
                    "direction": "column",
                    "fill": True,
                    "padding": "64px 72px 72px",
                    "justify": "space-between",
                },
                "children": [
                    {
                        "id": "brand",
                        "component": "BrandRowDark",
                        "props": {
                            "bind:eventName": "event.name",
                            "bind:accent": "event.accent_hex",
                        },
                    },
                    {
                        "id": "hero",
                        "type": "Stack",
                        "props": {"direction": "column", "gap": 20, "fill": True, "justify": "center"},
                        "children": hero_children,
                    },
                    {
                        "id": "cta",
                        "component": "CtaBottomLeft",
                        "props": {"label": cta_label, "backgroundColor": accent},
                    },
                ],
            },
        ],
    }
    return comp


def build_agenda_composition(
    *,
    headline: str,
    cta_label: str,
    accent: str,
    agenda_items: list[dict],
    export_size: str = "1080x1080",
) -> dict:
    """Dark agenda overview with numbered day rows."""
    comp = _dark_card_shell(accent=accent, export_size=export_size)
    comp["tree"] = {
        "id": "root",
        "type": "Layer",
        "props": {"fill": True},
        "children": [
            {"id": "bg", "component": "BgDarkGradient", "props": {"accent": accent}},
            {
                "id": "content",
                "type": "Stack",
                "props": {
                    "direction": "column",
                    "fill": True,
                    "padding": "64px 72px 72px",
                    "justify": "space-between",
                },
                "children": [
                    {
                        "id": "brand",
                        "component": "BrandRowDark",
                        "props": {
                            "bind:eventName": "event.name",
                            "bind:accent": "event.accent_hex",
                        },
                    },
                    {
                        "id": "main",
                        "type": "Stack",
                        "props": {"direction": "column", "fill": True},
                        "children": [
                            {
                                "id": "headline",
                                "component": "HeadlineHeroDark",
                                "props": {"text": headline, "fontSize": 52, "color": "#ffffff"},
                            },
                            {
                                "id": "timeline",
                                "component": "AgendaTimeline",
                                "props": {"items": agenda_items, "accent": accent},
                            },
                        ],
                    },
                    {
                        "id": "cta",
                        "component": "CtaBottomLeft",
                        "props": {"label": cta_label, "backgroundColor": accent},
                    },
                ],
            },
        ],
    }
    return comp


def build_venue_composition(
    *,
    headline: str,
    subheadline: str,
    cta_label: str,
    accent: str,
    export_size: str = "1080x1080",
) -> dict:
    """Dark venue spotlight with pin graphic."""
    comp = _dark_card_shell(accent=accent, export_size=export_size)
    comp["tree"] = {
        "id": "root",
        "type": "Layer",
        "props": {"fill": True},
        "children": [
            {"id": "bg", "component": "BgDarkGradient", "props": {"accent": accent}},
            {
                "id": "content",
                "type": "Stack",
                "props": {
                    "direction": "column",
                    "fill": True,
                    "padding": "64px 72px 72px",
                    "justify": "space-between",
                },
                "children": [
                    {
                        "id": "brand",
                        "component": "BrandRowDark",
                        "props": {
                            "bind:eventName": "event.name",
                            "bind:accent": "event.accent_hex",
                        },
                    },
                    {
                        "id": "hero",
                        "type": "Stack",
                        "props": {"direction": "column", "gap": 16, "fill": True, "justify": "center"},
                        "children": [
                            {
                                "id": "pin",
                                "component": "VenuePinGraphic",
                                "props": {"accent": accent},
                            },
                            {
                                "id": "headline",
                                "component": "HeadlineHeroDark",
                                "props": {"text": headline, "fontSize": 64, "color": "#ffffff"},
                            },
                            {
                                "id": "venue",
                                "component": "VenueAddressBlock",
                                "props": {"text": subheadline},
                            },
                            {
                                "id": "dates",
                                "component": "MetaIconRow",
                                "props": {"icon": "calendar", "bind:text": "event.dates"},
                            },
                            {
                                "id": "location",
                                "component": "MetaIconRow",
                                "props": {"icon": "pin", "bind:text": "event.location"},
                            },
                        ],
                    },
                    {
                        "id": "cta",
                        "component": "CtaBottomLeft",
                        "props": {"label": cta_label, "backgroundColor": accent},
                    },
                ],
            },
        ],
    }
    return comp


def _light_card_shell(*, accent: str, export_size: str, background: str = "#ffffff") -> dict:
    return {
        "version": 1,
        "canvas": {
            "size": _canvas_size(export_size),
            "radius": 24,
            "backgroundColor": background,
        },
        "theme": {
            "accent": accent,
            "fontFamily": "ui-sans-serif, system-ui, sans-serif",
            "palette": {
                "ink": "#0f172a",
                "inkMuted": "#475569",
                "surface": background,
            },
        },
        "assets": {},
        "image_requests": [],
    }


def build_social_proof_composition(
    *,
    headline: str,
    subheadline: str,
    cta_label: str,
    accent: str,
    stat_items: list[dict],
    export_size: str = "1080x1080",
) -> dict:
    comp = _light_card_shell(accent=accent, export_size=export_size)
    comp["tree"] = {
        "id": "root",
        "type": "Layer",
        "props": {"fill": True},
        "children": [
            {"id": "bg", "component": "BgMeshGradient", "props": {"accent": accent}},
            {
                "id": "content",
                "type": "Stack",
                "props": {
                    "direction": "column",
                    "fill": True,
                    "padding": "56px 60px 64px",
                    "justify": "space-between",
                },
                "children": [
                    {
                        "id": "brand",
                        "component": "BrandRowLight",
                        "props": {"bind:eventName": "event.name", "bind:accent": "event.accent_hex"},
                    },
                    {
                        "id": "main",
                        "type": "Stack",
                        "props": {"direction": "column", "gap": 24, "fill": True, "justify": "center"},
                        "children": [
                            {
                                "id": "headline",
                                "component": "HeadlineLG",
                                "props": {"text": headline, "textAlign": "center"},
                            },
                            {
                                "id": "stats",
                                "component": "StatPillRow",
                                "props": {"items": stat_items, "accent": accent},
                            },
                            {
                                "id": "subhead",
                                "component": "SubheadLight",
                                "props": {"text": subheadline, "textAlign": "center"},
                            },
                        ],
                    },
                    {
                        "id": "cta",
                        "component": "CtaBottomCenter",
                        "props": {"label": cta_label, "backgroundColor": accent},
                    },
                ],
            },
        ],
    }
    return comp


def build_last_call_composition(
    *,
    headline: str,
    subheadline: str,
    cta_label: str,
    accent: str,
    progress_percent: int,
    export_size: str = "1080x1080",
) -> dict:
    comp = _light_card_shell(accent=accent, export_size=export_size)
    comp["tree"] = {
        "id": "root",
        "type": "Layer",
        "props": {"fill": True},
        "children": [
            {"id": "bg", "component": "BgAccentGradient", "props": {"accent": accent, "variant": "bold"}},
            {"id": "confetti", "component": "ConfettiOverlay", "props": {}},
            {
                "id": "content",
                "type": "Stack",
                "props": {
                    "direction": "column",
                    "fill": True,
                    "padding": "56px 60px 64px",
                    "justify": "space-between",
                },
                "children": [
                    {
                        "id": "brand",
                        "component": "BrandRowLight",
                        "props": {"bind:eventName": "event.name", "bind:accent": "event.accent_hex"},
                    },
                    {
                        "id": "main",
                        "type": "Stack",
                        "props": {"direction": "column", "gap": 20, "fill": True, "justify": "center"},
                        "children": [
                            {
                                "id": "urgency",
                                "component": "UrgencyBadge",
                                "props": {"text": default_eyebrow_for_template("last_call"), "backgroundColor": "#ef4444"},
                            },
                            {
                                "id": "headline",
                                "component": "HeadlineHeroLight",
                                "props": {"text": headline, "fontSize": 52},
                            },
                            {
                                "id": "subhead",
                                "component": "SubheadLight",
                                "props": {"text": subheadline},
                            },
                            {
                                "id": "progress",
                                "component": "ProgressBar",
                                "props": {"value": progress_percent, "label": "Tickets sold", "accent": accent},
                            },
                        ],
                    },
                    {
                        "id": "cta",
                        "component": "CtaUrgentOrange",
                        "props": {"label": cta_label},
                    },
                ],
            },
        ],
    }
    return comp


def build_workshop_composition(
    *,
    headline: str,
    subheadline: str,
    cta_label: str,
    accent: str,
    ticket_price: str,
    faq_items: list[dict],
    sponsors: list[str],
    export_size: str = "1080x1080",
) -> dict:
    comp = _light_card_shell(accent=accent, export_size=export_size)
    faq_nodes = [
        {
            "id": f"faq_{i}",
            "component": "FaqAccordionRow",
            "props": {"question": item.get("q", ""), "answer": item.get("a", "")},
        }
        for i, item in enumerate(faq_items[:3])
    ]
    comp["tree"] = {
        "id": "root",
        "type": "Layer",
        "props": {"fill": True},
        "children": [
            {"id": "bg", "component": "BgSolidColor", "props": {"backgroundColor": "#ffffff"}},
            {
                "id": "content",
                "type": "Stack",
                "props": {
                    "direction": "column",
                    "fill": True,
                    "padding": "48px 56px 56px",
                    "justify": "space-between",
                    "gap": 20,
                },
                "children": [
                    {
                        "id": "brand",
                        "component": "BrandRowLight",
                        "props": {"bind:eventName": "event.name", "bind:accent": "event.accent_hex"},
                    },
                    {
                        "id": "main",
                        "type": "Stack",
                        "props": {"direction": "column", "gap": 16, "fill": True},
                        "children": [
                            {
                                "id": "headline",
                                "component": "HeadlineLG",
                                "props": {"text": headline},
                            },
                            {
                                "id": "ticket",
                                "component": "TicketTierCard",
                                "props": {
                                    "tier": "Workshop Pass",
                                    "price": ticket_price,
                                    "description": subheadline,
                                    "accent": accent,
                                },
                            },
                            *faq_nodes,
                            {
                                "id": "sponsors",
                                "component": "SponsorLogoGrid",
                                "props": {"logos": sponsors},
                            },
                        ],
                    },
                    {
                        "id": "cta",
                        "component": "CtaGradient",
                        "props": {"label": cta_label, "accent": accent},
                    },
                ],
            },
        ],
    }
    return comp


def build_composition_from_content(
    *,
    content: dict | None,
    branding: dict | None,
    export_size: str = "1080x1080",
    template_id: str = "",
    event_context: dict | None = None,
    user_prompt: str = "",
) -> dict:
    """Build a composition tree from content + template_id (card templates or networking shells)."""
    content = content if isinstance(content, dict) else {}
    branding = branding if isinstance(branding, dict) else {}
    accent = branding.get("accent") or "#7c3aed"
    if not isinstance(accent, str) or not accent.startswith("#"):
        accent = "#7c3aed"

    headline = str(content.get("headline") or "Join us")
    subheadline = str(content.get("subheadline") or "")
    cta_label = str(content.get("cta_label") or "Register Now")

    if template_id == "countdown":
        event_name = ""
        if isinstance(event_context, dict):
            event_name = str(event_context.get("name") or "")
        until = subheadline or (f"Until {event_name}" if event_name else "Until the event")
        return build_countdown_composition(
            subheadline=until,
            cta_label=cta_label,
            accent=accent,
            countdown_days=parse_countdown_days(content, ""),
            countdown_label=parse_countdown_label(content),
            export_size=export_size,
        )

    if template_id == "speakers_lineup":
        return build_speakers_lineup_composition(
            headline=headline,
            subheadline=subheadline or "Learn from the best minds in the industry.",
            cta_label=cta_label,
            accent=accent,
            speakers=resolve_speaker_items(content, event_context),
            footer_note=str(content.get("footer_note") or "& many more!"),
            export_size=export_size,
        )

    if template_id == "event_announcement":
        event_name = str((event_context or {}).get("name") or "")
        return build_announcement_composition(
            headline=headline or event_name or "Our Event",
            subheadline=subheadline,
            cta_label=cta_label,
            accent=accent,
            eyebrow=default_eyebrow_for_template("event_announcement"),
            stat_line=str(content.get("stat_line") or ""),
            export_size=export_size,
        )

    if template_id == "agenda_overview":
        return build_agenda_composition(
            headline=headline or "Agenda Overview",
            cta_label=cta_label or "View Full Agenda",
            accent=accent,
            agenda_items=resolve_agenda_items(content, event_context),
            export_size=export_size,
        )

    if template_id == "venue_spotlight":
        ctx = event_context if isinstance(event_context, dict) else {}
        city = str(ctx.get("city") or "")
        venue = str(ctx.get("venue") or ctx.get("location") or "")
        return build_venue_composition(
            headline=headline or (f"See You in {city}!" if city else "See You There!"),
            subheadline=subheadline or venue,
            cta_label=cta_label or "View Location",
            accent=accent,
            export_size=export_size,
        )

    if template_id == "social_proof":
        return build_social_proof_composition(
            headline=headline,
            subheadline=subheadline,
            cta_label=cta_label,
            accent=accent,
            stat_items=resolve_stat_pill_items(content, user_prompt),
            export_size=export_size,
        )

    if template_id == "last_call":
        return build_last_call_composition(
            headline=headline,
            subheadline=subheadline or "Don't miss out — seats are almost gone.",
            cta_label=cta_label,
            accent=accent,
            progress_percent=parse_progress_percent(content, user_prompt),
            export_size=export_size,
        )

    if template_id == "workshop":
        return build_workshop_composition(
            headline=headline,
            subheadline=subheadline or "Limited spots available.",
            cta_label=cta_label,
            accent=accent,
            ticket_price=parse_ticket_price(content, user_prompt),
            faq_items=resolve_faq_items(content),
            sponsors=resolve_sponsor_names(content),
            export_size=export_size,
        )

    recipe_id = networking_recipe_from_prompt(user_prompt, content)

    common = {
        "headline": headline,
        "subheadline": subheadline,
        "cta_label": cta_label,
        "accent": accent,
        "export_size": export_size,
    }

    if recipe_id == "networking_center_solid":
        return build_solid_center_composition(**common, fill_color=common.get("fill_color", "#ffffff"))
    if recipe_id == "networking_solid_left":
        return build_solid_left_composition(**common, fill_color=common.get("fill_color", "#ffffff"))
    if recipe_id == "networking_center_gradient":
        return build_gradient_center_composition(**common)
    if recipe_id == "networking_gradient_left":
        return build_gradient_left_composition(**common)
    if recipe_id == "networking_photo_left":
        return build_photo_hero_composition(
            **common,
            image_prompt=DEFAULT_CROWD_IMAGE_PROMPT,
        )
    return build_gradient_left_composition(**common)


def apply_card_template_if_needed(
    composition: dict,
    *,
    content: dict,
    branding: dict,
    export_size: str,
    user_prompt: str,
    event_context: dict | None = None,
) -> dict:
    """Apply countdown / speakers lineup shells when the prompt matches."""
    template_id = template_id_from_prompt(user_prompt)
    if not template_id:
        return composition

    accent = branding.get("accent") if isinstance(branding, dict) else "#7c3aed"
    if not isinstance(accent, str) or not accent.startswith("#"):
        accent = "#7c3aed"
    accent = resolve_accent_color(
        user_prompt,
        composition=composition,
        branding_accent=accent,
    )

    headline = str(content.get("headline") or "Join us")
    subheadline = str(content.get("subheadline") or "")
    cta_label = str(content.get("cta_label") or "Register Now")

    if template_id == "countdown":
        event_name = ""
        if isinstance(event_context, dict):
            event_name = str(event_context.get("name") or "")
        until = subheadline or (f"Until {event_name}" if event_name else "Until the event")
        template = build_countdown_composition(
            subheadline=until,
            cta_label=cta_label,
            accent=accent,
            countdown_days=parse_countdown_days(content, user_prompt),
            countdown_label=parse_countdown_label(content),
            export_size=export_size,
        )
    elif template_id == "speakers_lineup":
        template = build_speakers_lineup_composition(
            headline=headline,
            subheadline=subheadline or "Learn from the best minds in the industry.",
            cta_label=cta_label,
            accent=accent,
            speakers=resolve_speaker_items(content, event_context),
            footer_note=str(content.get("footer_note") or "& many more!"),
            export_size=export_size,
        )
    elif template_id == "event_announcement":
        event_name = ""
        if isinstance(event_context, dict):
            event_name = str(event_context.get("name") or "")
        template = build_announcement_composition(
            headline=headline or event_name or "Our Event",
            subheadline=subheadline,
            cta_label=cta_label,
            accent=accent,
            eyebrow=default_eyebrow_for_template("event_announcement"),
            stat_line=str(content.get("stat_line") or ""),
            export_size=export_size,
        )
    elif template_id == "agenda_overview":
        template = build_agenda_composition(
            headline=headline or "Agenda Overview",
            cta_label=cta_label or "View Full Agenda",
            accent=accent,
            agenda_items=resolve_agenda_items(content, event_context),
            export_size=export_size,
        )
    elif template_id == "venue_spotlight":
        ctx = event_context if isinstance(event_context, dict) else {}
        city = str(ctx.get("city") or "")
        venue = str(ctx.get("venue") or ctx.get("location") or "")
        template = build_venue_composition(
            headline=headline or (f"See You in {city}!" if city else "See You There!"),
            subheadline=subheadline or venue,
            cta_label=cta_label or "View Location",
            accent=accent,
            export_size=export_size,
        )
    elif template_id == "social_proof":
        template = build_social_proof_composition(
            headline=headline,
            subheadline=subheadline,
            cta_label=cta_label,
            accent=accent,
            stat_items=resolve_stat_pill_items(content, user_prompt),
            export_size=export_size,
        )
    elif template_id == "last_call":
        template = build_last_call_composition(
            headline=headline,
            subheadline=subheadline or "Don't miss out — seats are almost gone.",
            cta_label=cta_label,
            accent=accent,
            progress_percent=parse_progress_percent(content, user_prompt),
            export_size=export_size,
        )
    elif template_id == "workshop":
        template = build_workshop_composition(
            headline=headline,
            subheadline=subheadline or "Limited spots available.",
            cta_label=cta_label,
            accent=accent,
            ticket_price=parse_ticket_price(content, user_prompt),
            faq_items=resolve_faq_items(content),
            sponsors=resolve_sponsor_names(content),
            export_size=export_size,
        )
    else:
        return composition

    template["image_requests"] = list(composition.get("image_requests") or [])
    template["assets"] = dict(composition.get("assets") or {})
    return template


def apply_solid_template_if_needed(
    composition: dict,
    *,
    headline: str,
    subheadline: str,
    cta_label: str,
    accent: str,
    export_size: str,
    user_prompt: str,
) -> dict:
    """Replace AI tree with a known-good solid layout when the prompt asks for flat color."""
    if not prompt_wants_solid_background(user_prompt):
        return composition
    if prompt_wants_photo_background(user_prompt):
        return composition

    fill_color = resolve_solid_background_color(user_prompt, composition=composition)
    accent = resolve_accent_color(
        user_prompt,
        composition=composition,
        branding_accent=accent,
    )
    recipe_id = networking_recipe_from_prompt(user_prompt)
    common = {
        "headline": headline,
        "subheadline": subheadline,
        "cta_label": cta_label,
        "accent": accent,
        "fill_color": fill_color,
        "export_size": export_size,
    }
    if recipe_id == "networking_center_solid":
        template = build_solid_center_composition(**common)
    else:
        template = build_solid_left_composition(**common)

    template["image_requests"] = list(composition.get("image_requests") or [])
    template["assets"] = dict(composition.get("assets") or {})
    return sync_accent_from_prompt(template, user_prompt, branding_accent=accent)


def apply_gradient_template_if_needed(
    composition: dict,
    *,
    headline: str,
    subheadline: str,
    cta_label: str,
    accent: str,
    export_size: str,
    user_prompt: str,
) -> dict:
    """Replace AI tree with a known-good gradient layout when the prompt asks for it."""
    if not prompt_wants_gradient_background(user_prompt):
        return composition
    if prompt_wants_photo_background(user_prompt):
        return composition

    accent = resolve_accent_color(
        user_prompt,
        composition=composition,
        branding_accent=accent,
    )
    recipe_id = networking_recipe_from_prompt(user_prompt)
    common = {
        "headline": headline,
        "subheadline": subheadline,
        "cta_label": cta_label,
        "accent": accent,
        "export_size": export_size,
    }
    if recipe_id == "networking_center_gradient":
        template = build_gradient_center_composition(**common)
    else:
        template = build_gradient_left_composition(**common)

    template["image_requests"] = list(composition.get("image_requests") or [])
    template["assets"] = dict(composition.get("assets") or {})
    return sync_accent_from_prompt(template, user_prompt, branding_accent=accent)


def patch_composition_node(composition: dict, node_id: str, prop_updates: dict) -> dict:
    """Update props on a node by id (for user inline edit)."""
    if not isinstance(composition, dict):
        return composition

    def walk(node: dict) -> bool:
        if node.get("id") == node_id:
            props = node.get("props")
            if not isinstance(props, dict):
                props = {}
                node["props"] = props
            props.update(prop_updates)
            return True
        for child in node.get("children") or []:
            if isinstance(child, dict) and walk(child):
                return True
        return False

    tree = composition.get("tree")
    if isinstance(tree, dict):
        walk(tree)
    return composition


# Back-compat alias (tests)
build_composition_from_legacy_card = build_composition_from_content
