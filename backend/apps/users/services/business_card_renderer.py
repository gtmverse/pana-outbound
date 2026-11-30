"""
Server-side business card image renderer using Pillow and qrcode.
Generates PNG images from card data for templates 13-18.
"""

import io
import re
import requests
from PIL import Image, ImageDraw, ImageFont
import qrcode

# Default colors per layout (matches frontend TEMPLATE_DEFAULT_COLORS)
_SOCIAL_TYPE_LABELS = {
    "linkedin": "LinkedIn",
    "twitter": "Twitter",
    "facebook": "Facebook",
    "instagram": "Instagram",
    "github": "GitHub",
    "website": "Website",
    "other": "Link",
}


DEFAULT_COLORS = {
    "template-13": {"background": "#FFFFFF", "primary": "#1e3a8a", "secondary": "#0f172a", "tertiary": "#dbeafe"},
    "template-14": {"background": "#FFFFFF", "primary": "#134e4a", "secondary": "#0d3d38", "tertiary": "#ccfbf1"},
    "template-15": {"background": "#FFFFFF", "primary": "#312e81", "secondary": "#1e1b4b", "tertiary": "#e0e7ff"},
    "template-16": {"background": "#FEF3C7", "primary": "#B45309", "secondary": "#78350f", "tertiary": "#FEF9C3"},
    "template-17": {"background": "#0f172a", "primary": "#0f172a", "secondary": "#1e293b", "tertiary": "#f8fafc"},
    "template-18": {"background": "#0f0f0f", "primary": "#0f0f0f", "secondary": "#1f1f1f", "tertiary": "#FBBF24"},
    "template-21": {"background": "#FFFFFF", "primary": "#111827", "secondary": "#111827", "tertiary": "#f3f4f6"},
    "template-22": {"background": "#0f172a", "primary": "#0f172a", "secondary": "#0f172a", "tertiary": "#ffffff"},
    "template-23": {"background": "#f4eee6", "primary": "#8b5e3c", "secondary": "#2c2118", "tertiary": "#ffffff"},
    "template-24": {"background": "#12261d", "primary": "#12261d", "secondary": "#12261d", "tertiary": "#d7f5e3"},
    "template-25": {"background": "#111111", "primary": "#111111", "secondary": "#111111", "tertiary": "#D4F34A"},
    "template-26": {"background": "#FFFFFF", "primary": "#750cff", "secondary": "#5b00cc", "tertiary": "#eddfff"},
}


def _hex_to_rgb(hex_str):
    h = hex_str.lstrip("#")
    return tuple(int(h[i : i + 2], 16) for i in (0, 2, 4))


def _load_image_from_url(url, timeout=5):
    """Fetch image from URL, return PIL Image or None."""
    if not url:
        return None
    try:
        r = requests.get(url, timeout=timeout)
        r.raise_for_status()
        return Image.open(io.BytesIO(r.content)).convert("RGBA")
    except Exception:
        return None


def _get_avatar_image(card_data, primary_hex="1e3a8a"):
    """Get avatar as PIL Image from avatar_url or ui-avatars fallback."""
    avatar_url = card_data.get("avatar_url")
    if avatar_url:
        img = _load_image_from_url(avatar_url)
        if img:
            return img
    name = card_data.get("full_name") or "?"
    name_clean = re.sub(r"[^a-zA-Z0-9\s]", "", name)[:50]
    fallback = f"https://ui-avatars.com/api/?name={name_clean}&background={primary_hex}&color=fff&size=180"
    img = _load_image_from_url(fallback)
    if img:
        return img
    rgb = _hex_to_rgb(f"#{primary_hex}" if not primary_hex.startswith("#") else primary_hex)
    return Image.new("RGBA", (90, 90), rgb + (255,))


def _make_qr_pil(value, size=56, fg="#000000"):
    """Generate QR code as PIL Image."""
    qr = qrcode.QRCode(version=1, box_size=2, border=1, error_correction=qrcode.constants.ERROR_CORRECT_M)
    qr.add_data(value)
    qr.make(fit=True)
    img = qr.make_image(fill_color=fg, back_color="white")
    return img.resize((size, size), Image.Resampling.NEAREST)


def _get_font(size, bold=False):
    """Load a reasonable font. Fallback to default if not found."""
    paths = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
        "C:\\Windows\\Fonts\\arialbd.ttf" if bold else "C:\\Windows\\Fonts\\arial.ttf",
        "/System/Library/Fonts/Helvetica.ttc",
    ]
    for p in paths:
        try:
            return ImageFont.truetype(p, size)
        except (OSError, IOError):
            continue
    return ImageFont.load_default()


def _render_template_13(card_data, qr_value, colors, banner_url, scale=2):
    """Portrait 380×640 - Professional Banner (QR Top), room for Save Contact CTA."""
    w, h = 380 * scale, 640 * scale
    img = Image.new("RGBA", (w, h), _hex_to_rgb(colors.get("background", "#FFFFFF")) + (255,))
    draw = ImageDraw.Draw(img)

    banner_h = int(250 * scale)
    primary = colors.get("primary", "#1e3a8a")
    secondary = colors.get("secondary", "#0f172a")

    # Banner gradient
    banner_img = _load_image_from_url(banner_url) if banner_url else None
    if banner_img:
        banner_img = banner_img.resize((w, banner_h), Image.Resampling.LANCZOS)
        img.paste(banner_img, (0, 0))
    else:
        for y in range(banner_h):
            t = y / banner_h
            r = int(_hex_to_rgb(primary)[0] * (1 - t) + _hex_to_rgb(secondary)[0] * t)
            g = int(_hex_to_rgb(primary)[1] * (1 - t) + _hex_to_rgb(secondary)[1] * t)
            b = int(_hex_to_rgb(primary)[2] * (1 - t) + _hex_to_rgb(secondary)[2] * t)
            draw.line([(0, y), (w, y)], fill=(r, g, b, 255))

    # QR top-right
    qr_size = 56 * scale
    qr_img = _make_qr_pil(qr_value, qr_size)
    qr_box = Image.new("RGBA", (qr_size + 16, qr_size + 16), (255, 255, 255, 38))
    img.paste(qr_box, (w - qr_size - 34, 16))
    img.paste(qr_img, (w - qr_size - 26, 24))

    # Avatar (larger — matches web professional banner template)
    avatar_d = 110 * scale
    avatar = _get_avatar_image(card_data, primary.replace("#", ""))
    avatar = avatar.resize((avatar_d, avatar_d), Image.Resampling.LANCZOS)
    mask = Image.new("L", (avatar_d, avatar_d), 0)
    mask_draw = ImageDraw.Draw(mask)
    mask_draw.ellipse((0, 0, avatar_d, avatar_d), fill=255)
    avatar.putalpha(mask)
    border = 4 * scale
    white_circle = Image.new("RGBA", (avatar_d + border * 2, avatar_d + border * 2), (255, 255, 255, 255))
    mask2 = Image.new("L", (avatar_d + border * 2, avatar_d + border * 2), 0)
    ImageDraw.Draw(mask2).ellipse((0, 0, avatar_d + border * 2, avatar_d + border * 2), fill=255)
    white_circle.putalpha(mask2)
    img.paste(white_circle, (20, banner_h - avatar_d // 2 - border))
    img.paste(avatar, (20 + border, banner_h - avatar_d // 2), avatar)

    # Body
    fs = 16 * scale
    fs_title = 14 * scale
    font = _get_font(int(fs))
    font_title = _get_font(int(fs_title))
    font_small = _get_font(int(12 * scale))
    body_y = banner_h + avatar_d // 2 + 24

    name = card_data.get("full_name") or "Your Name"
    draw.text((20, body_y), name, fill=_hex_to_rgb("#19213d"), font=_get_font(int(24 * scale), bold=True))
    body_y += 36
    if card_data.get("designation"):
        draw.text((20, body_y), card_data["designation"], fill=_hex_to_rgb(primary), font=font_title)
        body_y += 24
    if card_data.get("company_name"):
        draw.text((20, body_y), card_data["company_name"], fill=_hex_to_rgb("#5d6481"), font=font)
        body_y += 28
    if card_data.get("bio"):
        bio = (card_data["bio"] or "")[:280]
        draw.text((20, body_y), bio, fill=_hex_to_rgb("#6b7280"), font=font_small)
        body_y += 36

    # Save Contact pill (visual, matches web / Popl-style CTA)
    btn_h = int(44 * scale)
    btn_w = w - 40
    btn_y = body_y + int(8 * scale)
    try:
        draw.rounded_rectangle(
            [20, btn_y, 20 + btn_w, btn_y + btn_h],
            radius=btn_h // 2,
            fill=(17, 24, 39),
        )
    except AttributeError:
        draw.rectangle([20, btn_y, 20 + btn_w, btn_y + btn_h], fill=(17, 24, 39))
    fbtn = _get_font(int(16 * scale), bold=True)
    lbl = "Save Contact"
    try:
        bbox = draw.textbbox((0, 0), lbl, font=fbtn)
        tw = bbox[2] - bbox[0]
        th = bbox[3] - bbox[1]
    except Exception:
        tw, th = int(100 * scale), int(18 * scale)
    draw.text(
        (20 + (btn_w - tw) // 2, btn_y + (btn_h - th) // 2 - int(2 * scale)),
        lbl,
        fill=(255, 255, 255),
        font=fbtn,
    )
    body_y = btn_y + btn_h + int(18 * scale)

    draw.line([(20, body_y), (w - 20, body_y)], fill=_hex_to_rgb("#e4e7f2"))
    body_y += 24

    contacts = []
    if card_data.get("phone_number"):
        contacts.append(("Phone", f"{card_data.get('phone_country_code', '')} {card_data['phone_number']}".strip()))
    if card_data.get("website"):
        contacts.append(("Website", card_data["website"]))
    if card_data.get("work_email"):
        contacts.append(("Email", card_data["work_email"]))
    for link in card_data.get("social_links") or []:
        url = (link.get("url") or "").strip()
        if not url:
            continue
        t = (link.get("type") or "other").lower()
        label = _SOCIAL_TYPE_LABELS.get(t, t[:1].upper() + t[1:] if t else "Link")
        contacts.append((label, url))
    if card_data.get("location"):
        contacts.append(("Location", card_data["location"]))
    if card_data.get("address"):
        contacts.append(("Address", card_data["address"]))

    for label, value in contacts[:12]:
        draw.text((20, body_y), label.upper(), fill=_hex_to_rgb("#a0a8c0"), font=font_small)
        body_y += 18
        draw.text((20, body_y), value[:60] + ("..." if len(value) > 60 else ""), fill=_hex_to_rgb("#3d4468"), font=font)
        body_y += 28

    return img.convert("RGB")


def _render_template_17(card_data, qr_value, colors, banner_url, scale=2):
    """Landscape 600x380 - Dark Professional."""
    w, h = 600 * scale, 380 * scale
    primary = colors.get("primary", "#0f172a")
    secondary = colors.get("secondary", "#1e293b")
    tertiary = colors.get("tertiary", "#f8fafc")

    img = Image.new("RGB", (w, h))
    draw = ImageDraw.Draw(img)
    for y in range(h):
        t = y / h
        r = int(_hex_to_rgb(primary)[0] * (1 - t) + _hex_to_rgb(secondary)[0] * t)
        g = int(_hex_to_rgb(primary)[1] * (1 - t) + _hex_to_rgb(secondary)[1] * t)
        b = int(_hex_to_rgb(primary)[2] * (1 - t) + _hex_to_rgb(secondary)[2] * t)
        draw.line([(0, y), (w, y)], fill=(r, g, b))

    avatar_size = 96 * scale
    primary_hex = primary.replace("#", "") or "0f172a"
    avatar = _get_avatar_image(card_data, primary_hex)
    avatar = avatar.resize((avatar_size, avatar_size), Image.Resampling.LANCZOS)
    mask = Image.new("L", (avatar_size, avatar_size), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, avatar_size, avatar_size), fill=255)
    avatar.putalpha(mask)
    img.paste(avatar, (32, h // 2 - avatar_size // 2), avatar)

    font_lg = _get_font(int(24 * scale), bold=True)
    font_md = _get_font(int(14 * scale))
    left_x = 32 + avatar_size + 24
    center_y = h // 2
    draw.text((left_x, center_y - 60), card_data.get("full_name") or "Your Name", fill=_hex_to_rgb(tertiary), font=font_lg)
    if card_data.get("designation"):
        draw.text((left_x, center_y - 24), card_data["designation"], fill=(204, 204, 204), font=font_md)
    if card_data.get("company_name"):
        draw.text((left_x, center_y), card_data["company_name"], fill=(153, 153, 153), font=font_md)

    right_x = w - 32
    contact_y = center_y - 50
    if card_data.get("phone_number"):
        draw.text((right_x - 200, contact_y), f"{card_data.get('phone_country_code', '')} {card_data['phone_number']}".strip(), fill=(230, 230, 230), font=font_md)
        contact_y += 24
    if card_data.get("work_email"):
        draw.text((right_x - 200, contact_y), card_data["work_email"], fill=(230, 230, 230), font=font_md)
        contact_y += 24
    if card_data.get("website"):
        draw.text((right_x - 200, contact_y), card_data["website"], fill=(230, 230, 230), font=font_md)

    qr_size = 64 * scale
    qr_img = _make_qr_pil(qr_value, qr_size, "#0f0f0f")
    img.paste(qr_img, (right_x - qr_size, center_y - qr_size // 2))

    return img


def _render_template_18(card_data, qr_value, colors, banner_url, scale=2):
    """Landscape 600x380 - Black & Yellow."""
    w, h = 600 * scale, 380 * scale
    primary = colors.get("primary", "#0f0f0f")
    secondary = colors.get("secondary", "#1f1f1f")
    tertiary = colors.get("tertiary", "#FBBF24")

    img = Image.new("RGB", (w, h))
    draw = ImageDraw.Draw(img)
    for y in range(h):
        t = y / h
        r = int(_hex_to_rgb(primary)[0] * (1 - t) + _hex_to_rgb(secondary)[0] * t)
        g = int(_hex_to_rgb(primary)[1] * (1 - t) + _hex_to_rgb(secondary)[1] * t)
        b = int(_hex_to_rgb(primary)[2] * (1 - t) + _hex_to_rgb(secondary)[2] * t)
        draw.line([(0, y), (w, y)], fill=(r, g, b))

    avatar_size = 96 * scale
    avatar = _get_avatar_image(card_data, "FBBF24")
    avatar = avatar.resize((avatar_size, avatar_size), Image.Resampling.LANCZOS)
    mask = Image.new("L", (avatar_size, avatar_size), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, avatar_size, avatar_size), fill=255)
    avatar.putalpha(mask)
    img.paste(avatar, (32, h // 2 - avatar_size // 2), avatar)

    font_lg = _get_font(int(24 * scale), bold=True)
    font_md = _get_font(int(14 * scale))
    left_x = 32 + avatar_size + 24
    center_y = h // 2
    draw.text((left_x, center_y - 60), card_data.get("full_name") or "Your Name", fill=_hex_to_rgb(tertiary), font=font_lg)
    if card_data.get("designation"):
        draw.text((left_x, center_y - 24), card_data["designation"], fill=_hex_to_rgb(tertiary), font=font_md)
    if card_data.get("company_name"):
        draw.text((left_x, center_y), card_data["company_name"], fill=(220, 170, 30), font=font_md)

    right_x = w - 32
    contact_y = center_y - 50
    if card_data.get("phone_number"):
        draw.text((right_x - 200, contact_y), f"{card_data.get('phone_country_code', '')} {card_data['phone_number']}".strip(), fill=_hex_to_rgb(tertiary), font=font_md)
        contact_y += 24
    if card_data.get("work_email"):
        draw.text((right_x - 200, contact_y), card_data["work_email"], fill=_hex_to_rgb(tertiary), font=font_md)
        contact_y += 24
    if card_data.get("website"):
        draw.text((right_x - 200, contact_y), card_data["website"], fill=_hex_to_rgb(tertiary), font=font_md)

    qr_size = 64 * scale
    qr_img = _make_qr_pil(qr_value, qr_size, "#0f0f0f")
    img.paste(qr_img, (right_x - qr_size, center_y - qr_size // 2))

    return img


def _render_template_16(card_data, qr_value, colors, banner_url, scale=2):
    """Landscape 600x380 - Figma gold design: dark bg, gold panel left, QR bottom right."""
    w, h = 600 * scale, 380 * scale
    img = Image.new("RGB", (w, h), (27, 27, 27))  # #1b1b1b
    draw = ImageDraw.Draw(img)

    left_w = int(334 * scale)  # gold panel width
    for y in range(h):
        t = y / h
        r = int(162 * (1 - t) + 252 * t)  # gold gradient approx
        g = int(110 * (1 - t) + 193 * t)
        b = int(63 * (1 - t) + 101 * t)
        draw.line([(0, y), (left_w, y)], fill=(r, g, b))

    font_lg = _get_font(int(36 * scale), bold=True)
    font_md = _get_font(int(17 * scale))
    font_sm = _get_font(int(14 * scale))
    pad = 32 * scale
    right_x = left_w + 24 * scale
    content_y = pad

    draw.text((pad, content_y), card_data.get("full_name") or "Your Name", fill=(0, 0, 0), font=font_lg)
    content_y += 42
    if card_data.get("designation"):
        draw.text((pad, content_y), card_data["designation"], fill=(0, 0, 0), font=font_md)
        content_y += 28

    right_col_x = left_w + 24 * scale
    if card_data.get("company_name"):
        draw.text((right_col_x, pad + 70 * scale), card_data["company_name"], fill=(210, 153, 75), font=font_md)

    contact_y = h - 140 * scale
    if card_data.get("phone_number"):
        draw.text((pad, contact_y), f"{card_data.get('phone_country_code', '')} {card_data['phone_number']}".strip(), fill=(0, 0, 0), font=font_sm)
        contact_y += 22
    if card_data.get("work_email"):
        draw.text((pad, contact_y), card_data["work_email"], fill=(0, 0, 0), font=font_sm)
        contact_y += 22
    if card_data.get("website"):
        draw.text((pad, contact_y), card_data["website"], fill=(0, 0, 0), font=font_sm)
        contact_y += 22
    if card_data.get("address"):
        draw.text((pad, contact_y), card_data["address"], fill=(0, 0, 0), font=font_sm)

    qr_inner = int(80 * scale)
    qr_pad = 4 * scale
    qr_total = qr_inner + 2 * qr_pad
    qr_img = _make_qr_pil(qr_value, qr_inner, "#1b1b1b")
    qr_x = int(w - 72 * scale - qr_total - 8 * scale)
    qr_y = int(h - 32 * scale - qr_total)
    draw.rectangle([qr_x, qr_y, qr_x + qr_total, qr_y + qr_total], fill=(210, 153, 75))
    img.paste(qr_img, (qr_x + qr_pad, qr_y + qr_pad))

    return img


def _render_template_14(card_data, qr_value, colors, banner_url, scale=2):
    """Portrait - QR Bottom. Use template-13 layout with QR at bottom."""
    return _render_template_13(card_data, qr_value, colors, banner_url, scale)


def _render_template_15(card_data, qr_value, colors, banner_url, scale=2):
    """Portrait - Full Contact."""
    return _render_template_13(card_data, qr_value, colors, banner_url, scale)


RENDERERS = {
    "template-13": _render_template_13,
    "template-14": _render_template_14,
    "template-15": _render_template_15,
    "template-16": _render_template_16,
    "template-17": _render_template_17,
    "template-18": _render_template_18,
    "template-21": _render_template_15,
    "template-22": _render_template_15,
    "template-23": _render_template_15,
    "template-24": _render_template_15,
    "template-25": _render_template_15,
    "template-26": _render_template_15,
}


def render_business_card(card_data, qr_value, layout_id="template-13", colors=None, banner_image_url=None, scale=2):
    """
    Render a business card to PNG bytes.

    Args:
        card_data: dict with full_name, designation, company_name, work_email, phone_number,
                   phone_country_code, website, address, social_links, avatar_url, company_logo
        qr_value: URL string for QR code (e.g. https://app.com/bc/{card_id})
        layout_id: template-13 .. template-18
        colors: dict with background, primary, secondary, tertiary (hex strings)
        banner_image_url: optional banner image URL from template
        scale: output scale (2 = 760x1200 for portrait)

    Returns:
        bytes: PNG image data
    """
    layout_id = layout_id or "template-13"
    defaults = DEFAULT_COLORS.get(layout_id, DEFAULT_COLORS["template-13"])
    merged = {**defaults, **(colors or {})}
    render_fn = RENDERERS.get(layout_id, _render_template_13)
    img = render_fn(card_data, qr_value, merged, banner_image_url, scale)
    buf = io.BytesIO()
    img.save(buf, format="PNG", optimize=True)
    return buf.getvalue()
