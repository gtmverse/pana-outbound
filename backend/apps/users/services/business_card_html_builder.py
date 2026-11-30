"""
Builds HTML for business card templates (mirrors React structure for Playwright screenshot).
Matches frontend template designs: icons, fonts, colors, sizes, QR styling.

FIXES:
- All pattern SVGs now have explicit width="100%" height="100%" attributes (CSS alone insufficient for inline SVGs)
- Body dot pattern wrapped in position:absolute overlay div so it fills parent regardless of parent height
- Template 18 card uses explicit height:380px instead of min-height so .left { height:100% } resolves correctly
- Template 17 card uses explicit height:380px for same reason
- All pattern functions remove redundant style width/height (replaced by attributes)
- Pattern IDs remain unique via id_suffix parameter
"""

import base64
import html
import io
import re
import urllib.parse

import qrcode

# ---------------------------------------------------------------------------
# Lucide-style SVG icons (stroke-based, 24x24 viewBox)
# ---------------------------------------------------------------------------
ICON_PHONE = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>'
ICON_GLOBE = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>'
ICON_MAIL = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/></svg>'
ICON_MAP_PIN = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>'
ICON_LINKEDIN = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-2-2 2 2 0 0 0-2 2v7h-4v-7a6 6 0 0 1 6-6z"/><rect width="4" height="12" x="2" y="9"/><circle cx="4" cy="4" r="2"/></svg>'
ICON_TWITTER = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 4s-.7 2.1-2 3.4c1.6 10-9.4 17.3-18 11.6 2.2.1 4.4-.6 6-2C3 15.5.5 9.6 3 5c2.2 2.6 5.6 4.1 9 4-.9-4.2 4-6.6 7-3.8 1.1 0 3-1.2 3-1.2z"/></svg>'
ICON_FACEBOOK = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z"/></svg>'
ICON_INSTAGRAM = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="20" height="20" x="2" y="2" rx="5" ry="5"/><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"/><line x1="17.5" y1="6.5" x2="17.51" y2="6.5"/></svg>'
ICON_GITHUB = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 22v-4a4.8 4.8 0 0 0-1-3.5c3 0 6-2 6-5.5.08-1.25-.27-2.48-1-3.5.28-1.15.28-2.35 0-3.5 0 0-1 0-3 1.5-2.64-.5-5.36-.5-8 0C6 2 5 2 5 2c-.3 1.15-.3 2.35 0 3.5A5.403 5.403 0 0 0 4 9c0 3.5 3 5.5 6 5.5-.39.49-.68 1.05-.85 1.65-.17.6-.22 1.23-.15 1.85v4"/><path d="M9 18c-4.51 2-5-2-7-2"/></svg>'

_SOCIAL_TYPE_LABELS = {
    "linkedin": "LinkedIn",
    "twitter": "Twitter",
    "facebook": "Facebook",
    "instagram": "Instagram",
    "github": "GitHub",
    "website": "Website",
    "other": "Link",
}


def _social_icon_key(link_type):
    t = (link_type or "other").lower()
    if t in ("linkedin", "twitter", "facebook", "instagram", "github"):
        return t
    return "globe"


def _append_social_contacts(contacts, social_links):
    for link in social_links or []:
        url = (link.get("url") or "").strip()
        if not url:
            continue
        t = (link.get("type") or "other").lower()
        icon_key = _social_icon_key(t)
        label = _SOCIAL_TYPE_LABELS.get(t, t[:1].upper() + t[1:] if t else "Link")
        contacts.append((icon_key, label, html.escape(url)))


def _icon_svg(icon_type, color="#fff", size=20):
    """Return inline SVG icon. icon_type: phone, globe, mail, map_pin, linkedin, twitter, etc."""
    icons = {
        "phone": ICON_PHONE,
        "globe": ICON_GLOBE,
        "mail": ICON_MAIL,
        "map_pin": ICON_MAP_PIN,
        "linkedin": ICON_LINKEDIN,
        "twitter": ICON_TWITTER,
        "facebook": ICON_FACEBOOK,
        "instagram": ICON_INSTAGRAM,
        "github": ICON_GITHUB,
    }
    svg = icons.get(icon_type, ICON_GLOBE)
    return svg.replace('stroke="currentColor"', f'stroke="{html.escape(color)}"').replace(
        'width="20" height="20"', f'width="{size}" height="{size}"'
    )


# ---------------------------------------------------------------------------
# Default color palettes per template
# ---------------------------------------------------------------------------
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
    "template-26": {
        "background": "#FFFFFF",
        "primary": "#750cff",
        "secondary": "#5b00cc",
        "tertiary": "#eddfff",
        "waveStart": "#B5A8FE",
        "waveEnd": "#FFBEE7",
    },
}


# ---------------------------------------------------------------------------
# Pattern helpers — FIXED
#
# Key fixes applied to ALL patterns:
#   1. Added xmlns="http://www.w3.org/2000/svg" (required for standalone inline SVG)
#   2. Added explicit width="100%" height="100%" ATTRIBUTES on <svg> tag
#      → CSS width/height alone doesn't size inline SVGs in all renderers (Playwright, wkhtmltopdf, etc.)
#   3. Removed the redundant style="... width:100%; height:100% ..." from the style attr
#      (kept only position:absolute;inset:0;pointer-events:none)
# ---------------------------------------------------------------------------

def _svg_dot_pattern(id_suffix="dots"):
    """White dot grid — for gradient/dark banner areas."""
    pid = f"bc-{id_suffix}"
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%"'
        f' style="position:absolute;inset:0;pointer-events:none;">'
        f'<defs>'
        f'<pattern id="{pid}" x="0" y="0" width="12" height="12" patternUnits="userSpaceOnUse">'
        f'<circle cx="2" cy="2" r="0.8" fill="white" opacity="0.25"/>'
        f'</pattern>'
        f'</defs>'
        f'<rect width="100%" height="100%" fill="url(#{pid})"/>'
        f'</svg>'
    )


def _svg_dot_pattern_light(id_suffix="dots-light"):
    """Subtle grey dot grid — for light/cream body areas."""
    pid = f"bc-{id_suffix}"
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%"'
        f' style="position:absolute;inset:0;pointer-events:none;">'
        f'<defs>'
        f'<pattern id="{pid}" x="0" y="0" width="16" height="16" patternUnits="userSpaceOnUse">'
        f'<circle cx="3" cy="3" r="0.6" fill="#64748b" opacity="0.08"/>'
        f'</pattern>'
        f'</defs>'
        f'<rect width="100%" height="100%" fill="url(#{pid})"/>'
        f'</svg>'
    )


def _svg_hexagon_pattern(id_suffix="hex"):
    """Hexagon outline grid — for dark panels."""
    pid = f"bc-{id_suffix}"
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%"'
        f' style="position:absolute;inset:0;pointer-events:none;">'
        f'<defs>'
        f'<pattern id="{pid}" x="0" y="0" width="28" height="24" patternUnits="userSpaceOnUse">'
        f'<path d="M 14 0 L 21 6 L 21 18 L 14 24 L 7 18 L 7 6 Z"'
        f' fill="none" stroke="white" stroke-width="0.4" opacity="0.2"/>'
        f'</pattern>'
        f'</defs>'
        f'<rect width="100%" height="100%" fill="url(#{pid})"/>'
        f'</svg>'
    )


def _svg_wave_pattern(fill="rgba(255,255,255,0.08)", id_suffix="wave"):
    """Soft top wave used on executive / consultant portraits."""
    pid = f"bc-{id_suffix}"
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="58%"'
        f' viewBox="0 0 380 380" preserveAspectRatio="none"'
        f' style="position:absolute;left:0;right:0;top:0;pointer-events:none;">'
        f'<path id="{pid}" d="M0 0h380v210C300 250 240 180 190 210 120 250 70 200 0 230V0Z"'
        f' fill="{html.escape(fill, quote=True)}"/>'
        f'</svg>'
    )


def _svg_crosshatch_pattern(id_suffix="cross"):
    """Diagonal crosshatch — for light panels."""
    pid = f"bc-{id_suffix}"
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%"'
        f' style="position:absolute;inset:0;pointer-events:none;">'
        f'<defs>'
        f'<pattern id="{pid}" x="0" y="0" width="8" height="8" patternUnits="userSpaceOnUse">'
        f'<path d="M 0 0 L 8 8 M 8 0 L 0 8" stroke="#475569" stroke-width="0.35" opacity="0.1"/>'
        f'</pattern>'
        f'</defs>'
        f'<rect width="100%" height="100%" fill="url(#{pid})"/>'
        f'</svg>'
    )


# ---------------------------------------------------------------------------
# Utility helpers
# ---------------------------------------------------------------------------

def _qr_data_url(value, size=56, fg="#000000", bg="#ffffff", transparent=False):
    qr = qrcode.QRCode(
        version=1,
        box_size=2,
        border=0 if transparent else 1,
        error_correction=qrcode.constants.ERROR_CORRECT_M,
    )
    qr.add_data(value)
    qr.make(fit=True)
    img = qr.make_image(fill_color=fg, back_color=bg).convert("RGBA")
    if transparent:
        pixels = []
        for px in img.getdata():
            if px[0] > 245 and px[1] > 245 and px[2] > 245:
                pixels.append((255, 255, 255, 0))
            else:
                pixels.append(px)
        img.putdata(pixels)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    b64 = base64.b64encode(buf.getvalue()).decode()
    return f"data:image/png;base64,{b64}"


def _avatar_url(card_data, primary_hex="1e3a8a"):
    if card_data.get("avatar_url"):
        return card_data["avatar_url"]
    name = (card_data.get("full_name") or "?").strip()
    name_clean = re.sub(r"[^a-zA-Z0-9\s]", "", name)[:50]
    return (
        f"https://ui-avatars.com/api/"
        f"?name={urllib.parse.quote(name_clean)}"
        f"&background={primary_hex}&color=fff&size=180"
    )


# ---------------------------------------------------------------------------
# Template 13 & 14 — Portrait 380×640
# ---------------------------------------------------------------------------

def _build_portrait_card(card_data, qr_value, colors, layout_id, qr_position="top"):
    """Portrait 380×640 — templates 13 and 14 (Save Contact CTA)."""
    primary = colors.get("primary", "#1e3a8a")
    secondary = colors.get("secondary", "#0f172a")
    primary_hex = primary.lstrip("#") or "1e3a8a"
    avatar_src = _avatar_url(card_data, primary_hex)
    qr_src = _qr_data_url(qr_value, 56, "#000")
    name = html.escape(card_data.get("full_name") or "Your Name")
    title = html.escape(card_data.get("designation") or "")
    company = html.escape(card_data.get("company_name") or "")
    location_txt = html.escape(card_data.get("location") or "")
    bio_txt = html.escape(card_data.get("bio") or "")
    align = (card_data.get("content_alignment") or "left").lower()
    text_align = "center" if align == "center" else "left"
    banner_gradient = f"linear-gradient(120deg, {primary} 0%, {secondary} 100%)"
    banner_img = colors.get("_banner_url")

    # Build contact list
    contacts = []
    phone = card_data.get("phone_number")
    if phone:
        contacts.append((
            "phone", "Phone",
            html.escape(f"{card_data.get('phone_country_code', '')} {phone}".strip()),
        ))
    if card_data.get("website"):
        contacts.append(("globe", "Website", html.escape(card_data["website"])))
    if card_data.get("work_email"):
        contacts.append(("mail", "Email", html.escape(card_data["work_email"])))
    _append_social_contacts(contacts, card_data.get("social_links"))
    if card_data.get("location"):
        contacts.append(("map_pin", "Location", location_txt))
    if card_data.get("address"):
        contacts.append(("map_pin", "Address", html.escape(card_data["address"])))

    # QR panel — top or bottom of banner (light chrome so it reads on photo banners)
    if qr_position == "top":
        qr_panel = f"""
        <div style="position:absolute;right:14px;top:0;display:flex;flex-direction:column;
                    align-items:center;gap:4px;border-radius:0 0 12px 12px;
                    background:rgba(255,255,255,0.96);border:1px solid rgba(229,231,235,0.95);
                    box-shadow:0 4px 12px rgba(0,0,0,0.08);backdrop-filter:blur(4px);
                    padding:8px 8px 6px 8px;">
          <div style="width:64px;height:64px;background:#fff;border-radius:8px;padding:4px;
                      box-shadow:0 1px 4px rgba(0,0,0,0.08);display:flex;
                      align-items:center;justify-content:center;">
            <img src="{qr_src}" width="56" height="56" alt="QR" />
          </div>
          <span style="font-size:11px;font-weight:600;letter-spacing:0.08em;
                       color:#4b5563;text-transform:uppercase;">Scan me</span>
        </div>"""
    else:
        qr_panel = f"""
        <div style="position:absolute;right:14px;bottom:0;display:flex;flex-direction:column;
                    align-items:center;gap:4px;border-radius:12px 12px 0 0;
                    background:rgba(255,255,255,0.96);border:1px solid rgba(229,231,235,0.95);
                    box-shadow:0 4px 12px rgba(0,0,0,0.08);backdrop-filter:blur(4px);
                    padding:6px 8px 8px 8px;">
          <div style="width:64px;height:64px;background:#fff;border-radius:8px;padding:4px;
                      box-shadow:0 1px 4px rgba(0,0,0,0.08);display:flex;
                      align-items:center;justify-content:center;">
            <img src="{qr_src}" width="56" height="56" alt="QR" />
          </div>
          <span style="font-size:11px;font-weight:600;letter-spacing:0.08em;
                       color:#4b5563;text-transform:uppercase;">Scan me</span>
        </div>"""

    # Banner background
    if banner_img:
        banner_inner = (
            f'<img src="{html.escape(banner_img)}" '
            f'style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;" />'
        )
    else:
        banner_inner = f'<div style="position:absolute;inset:0;background:{banner_gradient};"></div>'
        if layout_id in ("template-13", "template-15"):
            suffix = "t13-banner" if layout_id == "template-13" else "t15-banner"
            banner_inner += _svg_dot_pattern(suffix)

    # Contact rows
    contact_rows = "".join(
        f'''<div style="display:flex;align-items:center;gap:14px;margin-bottom:12px;">
          <div style="width:44px;height:44px;flex-shrink:0;border-radius:12px;
                      background:#171717;box-shadow:0 1px 2px rgba(0,0,0,0.06);display:flex;
                      align-items:center;justify-content:center;">
            {_icon_svg(icon_type, "#fff", 20)}
          </div>
          <div style="min-width:0;flex:1;">
            <div style="font-size:15px;font-weight:700;letter-spacing:-0.02em;color:#111827;
                        margin-bottom:2px;">{label}</div>
            <div style="font-size:15px;font-weight:500;color:#4b5563;line-height:1.35;
                        word-wrap:break-word;overflow-wrap:break-word;">{val}</div>
          </div>
        </div>'''
        for icon_type, label, val in contacts
    )

    # Company logo
    company_logo_html = (
        f'<div style="position:absolute;bottom:12px;right:18px;">'
        f'<img src="{html.escape(card_data.get("company_logo") or "")}" '
        f'style="max-height:32px;max-width:100px;object-fit:contain;" '
        f'onerror="this.style.display=\'none\'" /></div>'
    ) if card_data.get("company_logo") else ""

    # Body pattern overlay — FIX: wrapped in a position:absolute div that fills .body
    # so the SVG has a concrete bounding box regardless of .body's dynamic height.
    body_suffix = "t13-body" if layout_id == "template-13" else "t14-body"
    body_pattern_html = (
        f'<div style="position:absolute;inset:0;overflow:hidden;pointer-events:none;">'
        f'{_svg_dot_pattern_light(body_suffix)}'
        f'</div>'
    ) if layout_id in ("template-13", "template-14") else ""

    return f"""<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <link href="https://fonts.googleapis.com/css2?family=Sora:wght@400;600;700&display=swap" rel="stylesheet">
  <style>
    * {{ margin: 0; padding: 0; box-sizing: border-box; }}
    body {{
      font-family: 'Sora', system-ui, sans-serif;
      font-size: 16px;
      background: #f0f0f0;
      padding: 20px;
      display: flex;
      justify-content: center;
      align-items: center;
      min-height: 100vh;
    }}
    .card {{
      width: 380px;
      min-height: 640px;
      background: #fff;
      border-radius: 8px;
      border: 1px solid #d1d5db;
      box-shadow: 0 8px 32px rgba(44,140,245,0.14), 0 2px 8px rgba(0,0,0,0.08),
                  0 0 0 1px rgba(0,0,0,0.05);
      overflow: visible;
      position: relative;
    }}
    .banner {{
      position: relative;
      height: 250px;
      overflow: hidden;
    }}
    .avatar-wrap {{
      position: relative;
      padding-left: 20px;
      height: 61px;
    }}
    .avatar {{
      position: absolute;
      left: 20px;
      top: -49px;
      width: 98px;
      height: 98px;
      border-radius: 50%;
      background: #fff;
      box-shadow: 0 4px 16px rgba(44,140,245,0.22);
      display: flex;
      align-items: center;
      justify-content: center;
      overflow: hidden;
    }}
    .avatar img {{
      width: 90px;
      height: 90px;
      border-radius: 50%;
      object-fit: cover;
    }}
    /* FIX: position:relative required so the absolute pattern overlay anchors here */
    .body {{
      position: relative;
      padding: 20px 20px 24px;
      overflow: visible;
      min-height: 0;
    }}
    .divider {{
      height: 1px;
      background: linear-gradient(90deg, #e4e7f2, #f7f8fc);
      margin: 16px 0;
    }}
  </style>
</head>
<body>
  <div class="card">
    <div class="banner">
      {banner_inner}
      {qr_panel}
      {company_logo_html}
    </div>
    <div class="avatar-wrap">
      <div class="avatar">
        <img src="{html.escape(avatar_src)}" alt="{name}" />
      </div>
    </div>
    <div class="body">
      {body_pattern_html}
      <div style="position:relative;z-index:1;text-align:{text_align};">
        <h1 style="font-size:26px;font-weight:700;line-height:1.2;letter-spacing:-0.02em;color:#111827;margin-bottom:4px;">{name}</h1>
        {f'<p style="font-size:16px;font-weight:500;color:#4b5563;margin-bottom:2px;">{title}</p>' if title else ""}
        {f'<p style="font-size:16px;font-weight:500;color:#6b7280;">{company}</p>' if company else ""}
        {f'<p style="font-size:14px;color:#4b5563;margin-top:10px;line-height:1.5;">{bio_txt}</p>' if bio_txt else ""}
        <div style="margin:20px 0 18px 0;width:100%;">
          <div style="width:100%;padding:14px 24px;border-radius:9999px;background:#111827;color:#fff;font-size:16px;font-weight:600;text-align:center;letter-spacing:-0.01em;">Save Contact</div>
        </div>
        <div class="divider"></div>
        {contact_rows}
      </div>
    </div>
  </div>
</body>
</html>"""


# ---------------------------------------------------------------------------
# Template 15 — Portrait with QR in body
# ---------------------------------------------------------------------------

def _build_template_15_portrait(card_data, qr_value, colors, layout_id):
    """Template 15: Portrait with QR in body, Inter font, icon-only contact rows."""
    primary = colors.get("primary", "#312e81")
    secondary = colors.get("secondary", "#1e1b4b")
    primary_hex = primary.lstrip("#") or "312e81"
    avatar_src = _avatar_url(card_data, primary_hex)
    qr_src = _qr_data_url(qr_value, 64, "#000")
    name = html.escape(card_data.get("full_name") or "Your Name")
    title = html.escape(card_data.get("designation") or "")
    company = html.escape(card_data.get("company_name") or "")
    banner_img = colors.get("_banner_url")
    banner_gradient = f"linear-gradient(120deg, {primary} 0%, {secondary} 100%)"

    skip_types = {
        "department",
        "accreditations",
        "caption",
        "event",
        "hours",
        "event_date",
    }
    seen = set()
    contacts = []

    def add_contact(icon, value, kind):
        text = (value or "").strip()
        if not text or kind in seen:
            return
        seen.add(kind)
        contacts.append((icon, html.escape(text)))

    phone = card_data.get("phone_number")
    if phone:
        add_contact(
            "phone",
            f"{card_data.get('phone_country_code', '')} {phone}".strip(),
            "phone",
        )
    add_contact("mail", card_data.get("work_email"), "email")
    add_contact("globe", card_data.get("website"), "website")
    add_contact("map_pin", card_data.get("location"), "location")
    add_contact("map_pin", card_data.get("address"), "address")

    icon_for = {
        "phone": "phone",
        "email": "mail",
        "website": "globe",
        "location": "map_pin",
        "address": "map_pin",
    }
    for link in card_data.get("social_links") or []:
        url = (link.get("url") or "").strip()
        kind = (link.get("type") or "other").lower()
        if not url or kind in skip_types:
            continue
        add_contact(icon_for.get(kind, _social_icon_key(kind)), url, kind)

    role_line = " at ".join(filter(None, [title, company]))
    bio_txt = html.escape(card_data.get("bio") or "")

    contact_rows = "".join(
        f'<div style="display:flex;align-items:flex-start;gap:24px;margin-bottom:20px;">'
        f'<div style="width:32px;height:32px;flex-shrink:0;display:flex;align-items:center;'
        f'justify-content:center;">{_icon_svg(icon_type, "#5d6481", 20)}</div>'
        f'<span style="font-size:16px;font-weight:500;color:#5d6481;line-height:1.44;'
        f'word-wrap:break-word;flex:1;">{val}</span>'
        f'</div>'
        for icon_type, val in contacts
    )

    if banner_img:
        banner_inner = (
            f'<img src="{html.escape(banner_img)}" '
            f'style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;" />'
        )
    else:
        banner_inner = (
            f'<div style="position:absolute;inset:0;background:{banner_gradient};"></div>'
            + _svg_dot_pattern("t15-banner")
        )

    company_logo_html = (
        f'<div style="position:absolute;bottom:12px;right:18px;">'
        f'<img src="{html.escape(card_data.get("company_logo") or "")}" '
        f'style="max-height:32px;max-width:100px;object-fit:contain;" '
        f'onerror="this.style.display=\'none\'" /></div>'
    ) if card_data.get("company_logo") else ""

    return f"""<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&display=swap" rel="stylesheet">
  <style>
    * {{ margin: 0; padding: 0; box-sizing: border-box; }}
    body {{
      font-family: 'Inter', system-ui, sans-serif;
      font-size: 16px;
      background: #f0f0f0;
      padding: 20px;
      display: flex;
      justify-content: center;
      align-items: center;
      min-height: 100vh;
    }}
    .card {{
      width: 380px;
      min-height: 980px;
      background: #fff;
      border-radius: 8px;
      border: 1px solid #d1d5db;
      box-shadow: 0 8px 32px rgba(44,140,245,0.14), 0 2px 8px rgba(0,0,0,0.08);
      overflow: visible;
      position: relative;
    }}
    .banner {{
      position: relative;
      height: 250px;
      overflow: hidden;
    }}
    .avatar-wrap {{
      position: relative;
      padding-left: 20px;
      height: 61px;
    }}
    .avatar {{
      position: absolute;
      left: 20px;
      top: -49px;
      width: 98px;
      height: 98px;
      border-radius: 50%;
      background: #fff;
      box-shadow: 0 4px 16px rgba(44,140,245,0.22);
      display: flex;
      align-items: center;
      justify-content: center;
      overflow: hidden;
    }}
    .avatar img {{
      width: 90px;
      height: 90px;
      border-radius: 50%;
      object-fit: cover;
    }}
    .body {{ padding: 32px 32px 40px; }}
  </style>
</head>
<body>
  <div class="card">
    <div class="banner">
      {banner_inner}
      {company_logo_html}
    </div>
    <div class="avatar-wrap">
      <div class="avatar"><img src="{html.escape(avatar_src)}" alt="{name}" /></div>
    </div>
    <div class="body">
      <div style="display:flex;align-items:flex-end;justify-content:space-between;
                  gap:16px;margin-top:20px;">
        <div style="min-width:0;">
          <h2 style="font-size:30px;font-weight:600;letter-spacing:-0.3px;
                     color:#19213d;line-height:1.2;">{name}</h2>
          {f'<p style="font-size:16px;font-weight:400;color:#5d6481;margin-top:4px;">{role_line}</p>' if role_line else ''}
          {f'<p style="font-size:14px;color:#4b5563;margin-top:4px;line-height:1.45;">{bio_txt}</p>' if bio_txt else ''}
        </div>
        <div style="width:80px;height:80px;flex-shrink:0;background:#fff;border-radius:12px;
                    padding:8px;box-shadow:0 2px 10px rgba(24,16,117,0.13);display:flex;
                    align-items:center;justify-content:center;">
          <img src="{qr_src}" width="64" height="64" alt="QR" />
        </div>
      </div>
      <div style="margin-top:24px;">{contact_rows}</div>
    </div>
  </div>
</body>
</html>"""


# ---------------------------------------------------------------------------
# Template 17 — Landscape dark gradient
# ---------------------------------------------------------------------------

def _build_landscape_dark(card_data, qr_value, colors, layout_id):
    """Landscape 600x380 — template 17 (dark gradient with hexagon pattern)."""
    primary = colors.get("primary", "#0f172a")
    secondary = colors.get("secondary", "#1e293b")
    tertiary = colors.get("tertiary", "#f8fafc")
    primary_hex = tertiary.lstrip("#") or "e5e7eb"
    avatar_src = _avatar_url(card_data, primary_hex)
    qr_src = _qr_data_url(qr_value, 56, "#0f0f0f")
    name = html.escape(card_data.get("full_name") or "Your Name")
    title = html.escape(card_data.get("designation") or "")
    company = html.escape(card_data.get("company_name") or "")
    phone = (
        f"{card_data.get('phone_country_code', '')} {card_data.get('phone_number', '')}".strip()
        if card_data.get("phone_number") else ""
    )
    email = html.escape(card_data.get("work_email") or "")
    website = html.escape(card_data.get("website") or "")

    company_logo_html = (
        f'<div style="position:absolute;right:32px;top:24px;">'
        f'<img src="{html.escape(card_data.get("company_logo") or "")}" '
        f'style="max-height:40px;max-width:100px;object-fit:contain;opacity:0.9;" '
        f'onerror="this.style.display=\'none\'" /></div>'
    ) if card_data.get("company_logo") else ""

    return f"""<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
  <style>
    * {{ margin: 0; padding: 0; box-sizing: border-box; }}
    body {{
      font-family: 'Inter', system-ui, sans-serif;
      font-size: 16px;
      background: #f0f0f0;
      padding: 20px;
      display: flex;
      justify-content: center;
      align-items: center;
      min-height: 100vh;
    }}
    .card {{
      width: 600px;
      /* FIX: explicit height (not min-height) so child height:100% resolves correctly */
      height: 380px;
      border-radius: 8px;
      border: 1px solid #374151;
      box-shadow: 0 20px 25px -5px rgba(0,0,0,0.1);
      overflow: hidden;
      position: relative;
    }}
    .bg {{
      position: absolute;
      inset: 0;
      background: linear-gradient(135deg, {primary} 0%, {secondary} 100%);
    }}
    .left {{
      position: absolute;
      left: 32px;
      top: 50%;
      transform: translateY(-50%);
      display: flex;
      align-items: center;
      gap: 24px;
    }}
    .avatar {{
      width: 96px;
      height: 96px;
      border-radius: 50%;
      border: 2px solid rgba(255,255,255,0.2);
      overflow: hidden;
      flex-shrink: 0;
    }}
    .avatar img {{ width: 100%; height: 100%; object-fit: cover; }}
    .right {{
      position: absolute;
      right: 32px;
      top: 50%;
      transform: translateY(-50%);
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 16px;
    }}
    .contact {{
      display: flex;
      flex-direction: column;
      gap: 8px;
      text-align: right;
    }}
  </style>
</head>
<body>
  <div class="card">
    <div class="bg"></div>
    {_svg_hexagon_pattern("t17-hex")}
    <div class="left">
      <div class="avatar"><img src="{html.escape(avatar_src)}" alt="{name}" /></div>
      <div>
        <h1 style="font-size:24px;font-weight:700;color:{tertiary};">{name}</h1>
        {f'<p style="font-size:14px;font-weight:500;color:rgba(255,255,255,0.8);">{title}</p>' if title else ""}
        {f'<p style="font-size:14px;color:rgba(255,255,255,0.6);">{company}</p>' if company else ""}
      </div>
    </div>
    <div class="right">
      <div class="contact">
        {f'<span style="font-size:14px;font-weight:500;color:rgba(255,255,255,0.9);">{html.escape(phone)}</span>' if phone else ""}
        {f'<span style="font-size:14px;font-weight:500;color:rgba(255,255,255,0.9);">{email}</span>' if email else ""}
        {f'<span style="font-size:14px;font-weight:500;color:rgba(255,255,255,0.9);">{website}</span>' if website else ""}
      </div>
      <div style="display:flex;flex-direction:column;align-items:center;gap:4px;">
        <div style="width:64px;height:64px;background:#fff;border-radius:8px;padding:4px;
                    display:flex;align-items:center;justify-content:center;">
          <img src="{qr_src}" width="56" height="56" alt="QR" />
        </div>
        <span style="font-size:12px;font-weight:500;letter-spacing:0.05em;
                     color:rgba(255,255,255,0.7);text-transform:uppercase;">Scan</span>
      </div>
    </div>
    {company_logo_html}
  </div>
</body>
</html>"""


# ---------------------------------------------------------------------------
# Template 16 — Gold (Figma design)
# ---------------------------------------------------------------------------

def _build_template_16_figma(card_data, qr_value, colors):
    """Template 16: Gold business card — Figma-matched layout."""
    gold_gradient = "linear-gradient(0deg, #a26e3f 0%, #fcc165 27.9%, #c08647 54.8%, #d2994b 84.6%)"
    qr_src = _qr_data_url(qr_value, 80, "#d2994b", "#1b1b1b")
    name = html.escape(card_data.get("full_name") or "Your Name")
    title = html.escape(card_data.get("designation") or "")
    company = html.escape(card_data.get("company_name") or "")
    phone = (
        f"{card_data.get('phone_country_code', '')} {card_data.get('phone_number', '')}".strip()
        if card_data.get("phone_number") else ""
    )
    email = html.escape(card_data.get("work_email") or "")
    website = html.escape(card_data.get("website") or "")
    address = html.escape(card_data.get("address") or "")

    contact_rows_data = []
    if phone:    contact_rows_data.append(("phone", phone))
    if website:  contact_rows_data.append(("globe", website))
    if email:    contact_rows_data.append(("mail", email))
    if address:  contact_rows_data.append(("map_pin", address))

    contact_html = "".join(
        f'<div style="display:flex;align-items:center;gap:12px;margin-bottom:14px;">'
        f'<div style="width:36px;height:36px;flex-shrink:0;background:rgba(0,0,0,0.12);'
        f'border:1px solid rgba(0,0,0,0.18);border-radius:6px;display:flex;'
        f'align-items:center;justify-content:center;">{_icon_svg(icon_type, "#1b1b1b", 18)}</div>'
        f'<span style="font-weight:500;font-size:14px;color:#1b1b1b;word-wrap:break-word;'
        f'overflow-wrap:break-word;flex:1;min-width:0;line-height:1.35;">'
        f'{html.escape(val)}</span></div>'
        for icon_type, val in contact_rows_data
    )

    logo_part = ""
    if card_data.get("company_logo"):
        logo_part = (
            f'<div style="width:96px;height:80px;display:flex;align-items:center;'
            f'justify-content:center;">'
            f'<img src="{html.escape(card_data["company_logo"])}" '
            f'style="max-width:100%;max-height:100%;object-fit:contain;" '
            f'onerror="this.style.display=\'none\'" /></div>'
        )

    company_part = (
        f'<p style="margin:2px 0 0;font-weight:500;font-size:21px;line-height:1.04;'
        f'color:#d2994b;word-wrap:break-word;overflow-wrap:break-word;'
        f'text-align:center;max-width:140px;">{company}</p>'
    ) if company else ""

    logo_company_html = (
        f'<div style="display:flex;flex-direction:column;align-items:center;gap:2px;">'
        f'{logo_part}{company_part}</div>'
    )

    return f"""<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
  <style>
    * {{ margin: 0; padding: 0; box-sizing: border-box; }}
    body {{
      font-family: 'Inter', sans-serif;
      background: #f0f0f0;
      padding: 20px;
      display: flex;
      justify-content: center;
      align-items: center;
      min-height: 100vh;
    }}
    .card {{
      width: 600px;
      height: 380px;
      background: #1b1b1b;
      border-radius: 8px;
      position: relative;
      box-shadow: 0 6px 48px rgba(151,151,151,0.08);
      overflow: hidden;
    }}
    .card-bg {{
      position: absolute;
      inset: 0;
      z-index: 0;
      pointer-events: none;
    }}
    .card-bg .gold-panel {{
      position: absolute;
      top: 50%;
      left: 0;
      transform: translateY(-50%) rotate(180deg);
      width: 334px;
      height: 380px;
      background: {gold_gradient};
      border-radius: 63px 0 0 63px;
    }}
    .card-bg .vignette {{
      position: absolute;
      top: 0; left: 0;
      width: 600px;
      height: 380px;
      background: radial-gradient(ellipse at 100% 50%, rgba(0,0,0,0.9) 0%, rgba(0,0,0,0) 60%);
    }}
    .card-bg .gold-strip {{
      position: absolute;
      top: 0;
      right: 0;
      width: 12px;
      height: 100%;
      background: {gold_gradient};
      border-radius: 190px 0 0 190px;
    }}
    .card-content {{
      position: relative;
      z-index: 2;
      display: flex;
      padding: 32px 56px 32px 32px;
      height: 100%;
      box-sizing: border-box;
    }}
    .left-col {{
      flex: 1;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      min-width: 0;
      overflow: visible;
      padding-right: 20px;
    }}
    .name-block {{
      flex-shrink: 0;
      overflow: visible;
    }}
    .name-block .name {{
      margin: 0;
      font-weight: 600;
      font-size: 36px;
      line-height: 1.2;
      color: #1b1b1b;
      white-space: normal;
      overflow: visible;
      word-wrap: break-word;
      overflow-wrap: break-word;
    }}
    .name-block .role {{
      margin: 6px 0 0;
      font-weight: 400;
      font-size: 17px;
      line-height: 1.25;
      color: rgba(0,0,0,0.75);
      white-space: normal;
      overflow: visible;
      word-wrap: break-word;
      overflow-wrap: break-word;
    }}
    .contacts-block {{
      display: flex;
      flex-direction: column;
      justify-content: flex-end;
    }}
    .right-col {{
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: space-between;
      flex-shrink: 0;
      width: 140px;
      z-index: 3;
      padding-bottom: 14px;
    }}
    .qr-wrapper {{
      width: 88px;
      height: 88px;
      border-radius: 12px;
      overflow: hidden;
      background: radial-gradient(ellipse at 100% 50%, rgba(0,0,0,0.9) 0%, rgba(0,0,0,0) 60%);
      display: flex;
      align-items: center;
      justify-content: center;
    }}
  </style>
</head>
<body>
  <div class="card">
    <div class="card-bg">
      <div class="gold-panel"></div>
      <div class="vignette"></div>
      <div class="gold-strip"></div>
    </div>
    <div class="card-content">
      <div class="left-col">
        <div class="name-block">
          <p class="name">{name}</p>
          {f'<p class="role">{title}</p>' if title else ''}
        </div>
        <div class="contacts-block">
          {contact_html}
        </div>
      </div>
      <div class="right-col">
        {logo_company_html}
        <div class="qr-wrapper">
          <img src="{qr_src}" width="80" height="80" alt="QR" />
        </div>
      </div>
    </div>
  </div>
</body>
</html>"""


# ---------------------------------------------------------------------------
# Template 18 — Landscape split (black & yellow)
# ---------------------------------------------------------------------------

def _build_landscape_split(card_data, qr_value, colors, layout_id, is_golden=False, hide_avatar=False):
    """Landscape 600×380 — template 18 (black & yellow). Template 16 delegates to Figma builder."""
    if is_golden and hide_avatar:
        return _build_template_16_figma(card_data, qr_value, colors)

    primary = colors.get("primary", "#0f0f0f")
    secondary = colors.get("secondary", "#1f1f1f")
    tertiary = colors.get("tertiary", "#FBBF24")
    avatar_src = _avatar_url(card_data, "fbbf24")
    qr_src = _qr_data_url(qr_value, 48, "#0f0f0f", "#FBBF24")
    name = html.escape(card_data.get("full_name") or "Your Name")
    title = html.escape(card_data.get("designation") or "")
    company = html.escape(card_data.get("company_name") or "")
    phone = (
        f"{card_data.get('phone_country_code', '')} {card_data.get('phone_number', '')}".strip()
        if card_data.get("phone_number") else ""
    )
    email = html.escape(card_data.get("work_email") or "")
    website = html.escape(card_data.get("website") or "")

    contact_items = []
    if phone:   contact_items.append(("phone", phone))
    if email:   contact_items.append(("mail", email))
    if website: contact_items.append(("globe", website))

    contact_rows = "".join(
        f'<div style="display:flex;align-items:flex-start;gap:8px;margin-bottom:8px;">'
        f'<div style="flex-shrink:0;">{_icon_svg(icon_type, primary, 16)}</div>'
        f'<span style="font-size:14px;font-weight:500;color:{secondary};word-wrap:break-word;min-width:0;">'
        f'{html.escape(val)}</span></div>'
        for icon_type, val in contact_items
    )

    company_logo_html = (
        f'<div style="position:absolute;right:16px;top:16px;">'
        f'<img src="{html.escape(card_data.get("company_logo") or "")}" '
        f'style="max-height:40px;max-width:80px;object-fit:contain;opacity:0.9;" '
        f'onerror="this.style.display=\'none\'" /></div>'
    ) if card_data.get("company_logo") else ""

    return f"""<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
  <style>
    * {{ margin: 0; padding: 0; box-sizing: border-box; }}
    body {{
      font-family: 'Inter', system-ui, sans-serif;
      background: #f0f0f0;
      padding: 20px;
      display: flex;
      justify-content: center;
      align-items: center;
      min-height: 100vh;
    }}
    .card {{
      width: 600px;
      /* FIX: explicit height so .left { height:100% } resolves correctly */
      height: 380px;
      border-radius: 8px;
      overflow: hidden;
      position: relative;
      box-shadow: 0 20px 25px -5px rgba(0,0,0,0.1);
      border: 1px solid #1f2937;
    }}
    /* FIX: .left needs position:relative wrapping the pattern SVG, but the SVG
       uses position:absolute so .left must itself be positioned — it already is
       (position:absolute). height is now resolved via explicit card height above. */
    .left {{
      position: absolute;
      left: 0; top: 0;
      width: 50%;
      height: 100%;
      background: linear-gradient(180deg, {primary} 0%, {secondary} 100%);
      overflow: hidden;
    }}
    .right {{
      position: absolute;
      right: 0; top: 0;
      width: 50%;
      height: 100%;
      background: {tertiary};
      display: flex;
      flex-direction: column;
      justify-content: center;
      padding: 24px 32px;
      word-wrap: break-word;
      overflow-wrap: break-word;
      overflow: hidden;
    }}
    .avatar {{
      position: absolute;
      left: 24px; top: 24px;
      width: 80px; height: 80px;
      border-radius: 50%;
      border: 2px solid rgba(251,191,36,0.4);
      overflow: hidden;
    }}
    .avatar img {{ width: 100%; height: 100%; object-fit: cover; }}
    .qr-wrap {{
      position: absolute;
      left: 24px; bottom: 24px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 4px;
    }}
  </style>
</head>
<body>
  <div class="card">
    <div class="left">
      {_svg_dot_pattern("t18-left-dots")}
      <div class="avatar"><img src="{html.escape(avatar_src)}" alt="{name}" /></div>
      <div class="qr-wrap">
        <div style="width:56px;height:56px;background:#FBBF24;border-radius:8px;padding:4px;
                    display:flex;align-items:center;justify-content:center;">
          <img src="{qr_src}" width="48" height="48" alt="QR" />
        </div>
        <span style="font-size:12px;font-weight:600;letter-spacing:0.05em;
                     color:#FBBF24;text-transform:uppercase;">Scan</span>
      </div>
      {company_logo_html}
    </div>
    <div class="right">
      <h1 style="font-size:24px;font-weight:700;color:{primary};
                 margin-bottom:4px;letter-spacing:-0.025em;">{name}</h1>
      {f'<p style="font-size:14px;font-weight:600;color:{secondary};margin-bottom:2px;">{title}</p>' if title else ""}
      {f'<p style="font-size:14px;font-weight:500;color:{secondary};margin-bottom:16px;opacity:0.9;">{company}</p>' if company else ""}
      {contact_rows}
    </div>
  </div>
</body>
</html>"""


# ---------------------------------------------------------------------------
# Templates 21–24 — Professional / Executive / Consultant / Investor
# ---------------------------------------------------------------------------

_ROLE_SKIP_ICON_TYPES = {"department", "accreditations", "phone", "address", "location"}


def _role_split_tags(value):
    parts = []
    for chunk in re.split(r"[,·|/]", str(value or "")):
        text = chunk.strip()
        if text:
            parts.append(text)
        if len(parts) >= 4:
            break
    return parts


def _role_social_rows(card_data):
    rows = []
    for link in card_data.get("social_links") or []:
        url = (link.get("url") or "").strip()
        kind = (link.get("type") or "").lower()
        if not url or kind in _ROLE_SKIP_ICON_TYPES:
            continue
        rows.append((kind or "globe", url))
        if len(rows) >= 4:
            break
    return rows


def _role_tags(card_data, prefer="department"):
    department = ""
    accreditations = ""
    for link in card_data.get("social_links") or []:
        kind = (link.get("type") or "").lower()
        url = (link.get("url") or "").strip()
        if kind == "department":
            department = url
        elif kind == "accreditations":
            accreditations = url
    primary = department if prefer == "department" else accreditations
    secondary = accreditations if prefer == "department" else department
    tags = _role_split_tags(primary)
    return tags or _role_split_tags(secondary)


def _role_meeting_url(card_data):
    calendly = ""
    for link in card_data.get("social_links") or []:
        if (link.get("type") or "").lower() == "calendly":
            calendly = (link.get("url") or "").strip()
            break
    raw = calendly or (card_data.get("website") or "").strip()
    if not raw:
        return ""
    if re.match(r"^https?://", raw, re.I):
        return raw
    return f"https://{raw}"


def _role_theme(variant, colors):
    if variant == "executive":
        bg = colors.get("secondary") or "#0f172a"
        return {
            "card_bg": bg,
            "text": "#f8fafc",
            "muted": "rgba(248,250,252,0.68)",
            "name": "#ffffff",
            "icon_bg": "rgba(255,255,255,0.1)",
            "icon_color": "#ffffff",
            "cta_bg": "#ffffff",
            "cta_color": bg,
            "secondary_border": "rgba(255,255,255,0.28)",
            "tag_bg": "rgba(255,255,255,0.1)",
            "tag_color": "#e2e8f0",
            "ring": "rgba(255,255,255,0.92)",
            "qr_wrap": "#ffffff",
            "wave": "rgba(255,255,255,0.08)",
            "footer": "Great conversations create opportunities.",
            "primary_label": "Save Contact",
            "secondary_label": "Book a Meeting",
            "tags_label": "",
            "prefer_tags": "department",
            "show_tags": False,
            "show_wave": True,
        }
    if variant == "consultant":
        cta = colors.get("primary") or "#8b5e3c"
        return {
            "card_bg": colors.get("background") or "#f4eee6",
            "text": "#3f2f23",
            "muted": "#7a6758",
            "name": colors.get("secondary") or "#2c2118",
            "icon_bg": "rgba(255,255,255,0.78)",
            "icon_color": "#3f2f23",
            "cta_bg": cta,
            "cta_color": "#ffffff",
            "secondary_border": "transparent",
            "tag_bg": "rgba(255,255,255,0.78)",
            "tag_color": "#5c4a3c",
            "ring": "#ffffff",
            "qr_wrap": "#ffffff",
            "wave": "rgba(255,255,255,0.52)",
            "footer": "Let's build what's next.",
            "primary_label": "Book a Consultation",
            "secondary_label": "",
            "tags_label": "",
            "prefer_tags": "department",
            "show_tags": True,
            "show_wave": True,
        }
    if variant == "investor":
        bg = colors.get("secondary") or "#12261d"
        cta = colors.get("tertiary") or "#d7f5e3"
        return {
            "card_bg": bg,
            "text": "#ecfdf3",
            "muted": "rgba(236,253,243,0.7)",
            "name": "#ffffff",
            "icon_bg": "rgba(255,255,255,0.08)",
            "icon_color": "#ecfdf3",
            "cta_bg": cta,
            "cta_color": bg,
            "secondary_border": "transparent",
            "tag_bg": "rgba(215,245,227,0.12)",
            "tag_color": "#d7f5e3",
            "ring": "rgba(255,255,255,0.92)",
            "qr_wrap": "#ffffff",
            "wave": "",
            "footer": "",
            "primary_label": "Let's Connect",
            "secondary_label": "",
            "tags_label": "Investment interests",
            "prefer_tags": "accreditations",
            "show_tags": True,
            "show_wave": False,
        }
    ink = colors.get("secondary") or "#111827"
    cta = colors.get("primary") or "#111827"
    return {
        "card_bg": colors.get("background") or "#ffffff",
        "text": ink,
        "muted": "#6b7280",
        "name": ink,
        "icon_bg": "#f3f4f6",
        "icon_color": ink,
        "cta_bg": cta,
        "cta_color": "#ffffff",
        "secondary_border": "transparent",
        "tag_bg": "#f3f4f6",
        "tag_color": "#374151",
        "ring": "#ffffff",
        "qr_wrap": "#ffffff",
        "wave": "",
        "footer": "Let's connect and make every event count.",
        "primary_label": "Save Contact",
        "secondary_label": "",
        "tags_label": "",
        "prefer_tags": "department",
        "show_tags": False,
        "show_wave": False,
    }


def _build_role_portrait(card_data, qr_value, colors, variant):
    """Portrait 380×720 — Professional / Executive / Consultant / Investor."""
    theme = _role_theme(variant, colors)
    name_raw = card_data.get("full_name") or "Your Name"
    name = html.escape(name_raw)
    title = html.escape(card_data.get("designation") or "")
    company_raw = card_data.get("company_name") or ""
    company = html.escape(company_raw)
    bio = html.escape((card_data.get("bio") or "").strip())
    logo = (card_data.get("company_logo") or "").strip()
    wordmark = html.escape((company_raw or "Card").split()[0] if (company_raw or "Card") else "Card")
    primary_hex = (colors.get("primary") or "#111827").lstrip("#") or "111827"
    avatar_src = html.escape(_avatar_url(card_data, primary_hex))
    qr_src = _qr_data_url(qr_value, 56, "#000")
    icons = _role_social_rows(card_data)
    tags = _role_tags(card_data, theme["prefer_tags"]) if theme["show_tags"] else []
    book_url = _role_meeting_url(card_data)

    wave_html = (
        _svg_wave_pattern(theme["wave"], f"wave-{variant}") if theme["show_wave"] else ""
    )

    if logo:
        brand_html = (
            f'<img src="{html.escape(logo)}" alt="" '
            f'style="height:28px;max-width:128px;object-fit:contain;object-position:left;" />'
        )
    else:
        brand_html = (
            f'<p style="margin:0;font-size:16px;font-weight:600;letter-spacing:-0.02em;'
            f'color:{theme["name"]};">{wordmark}'
            f'<span style="font-size:10px;font-weight:500;opacity:0.6;vertical-align:super;">+</span></p>'
        )

    qr_html = (
        f'<div style="flex-shrink:0;background:{theme["qr_wrap"]};border-radius:12px;padding:5px;">'
        f'<img src="{qr_src}" width="56" height="56" alt="QR" /></div>'
        if (qr_value or "").strip()
        else '<span style="width:28px;height:28px;"></span>'
    )

    title_html = (
        f'<p style="margin:6px 0 0;font-size:15px;font-weight:500;line-height:1.35;'
        f'color:{theme["muted"]};">{title}</p>'
        if title
        else ""
    )
    company_html = (
        f'<p style="margin:2px 0 0;font-size:14px;font-weight:500;line-height:1.35;'
        f'color:{theme["text"]};">{company}</p>'
        if company
        else ""
    )
    bio_html = (
        f'<p style="margin:12px 0 0;max-width:276px;font-size:13px;line-height:1.55;'
        f'color:{theme["muted"]};">{bio}</p>'
        if bio
        else ""
    )

    tags_html = ""
    if tags:
        label_html = (
            f'<p style="margin:0 0 8px;font-size:11px;font-weight:500;letter-spacing:0.14em;'
            f'text-transform:uppercase;color:{theme["muted"]};">{html.escape(theme["tags_label"])}</p>'
            if theme["tags_label"]
            else ""
        )
        chips = "".join(
            f'<span style="border-radius:9999px;padding:5px 10px;font-size:11px;font-weight:500;'
            f'background:{theme["tag_bg"]};color:{theme["tag_color"]};">{html.escape(tag)}</span>'
            for tag in tags
        )
        tags_html = (
            f'<div style="margin-top:16px;width:100%;">{label_html}'
            f'<div style="display:flex;flex-wrap:wrap;justify-content:center;gap:6px;">{chips}</div></div>'
        )

    icons_html = ""
    if icons:
        icon_items = "".join(
            f'<span style="display:flex;align-items:center;justify-content:center;width:40px;height:40px;'
            f'border-radius:14px;background:{theme["icon_bg"]};color:{theme["icon_color"]};">'
            f'{_icon_svg(_social_icon_key(kind), theme["icon_color"], 18)}</span>'
            for kind, _url in icons
        )
        icons_html = (
            f'<div style="margin-top:20px;display:flex;align-items:center;justify-content:center;'
            f'gap:10px;">{icon_items}</div>'
        )

    secondary_html = ""
    if theme["secondary_label"] and book_url:
        secondary_html = (
            f'<a href="{html.escape(book_url, quote=True)}" '
            f'style="margin-top:10px;display:flex;align-items:center;justify-content:center;'
            f'width:100%;border:1px solid {theme["secondary_border"]};border-radius:9999px;'
            f'padding:11px 20px;font-size:15px;font-weight:600;letter-spacing:-0.01em;'
            f'color:{theme["text"]};text-decoration:none;">{html.escape(theme["secondary_label"])}</a>'
        )

    footer_html = (
        f'<p style="margin:20px 0 0;font-size:13px;font-style:italic;line-height:1.4;'
        f'color:{theme["muted"]};font-family:Georgia,\'Times New Roman\',serif;">'
        f'{html.escape(theme["footer"])}</p>'
        if theme["footer"]
        else ""
    )

    return f"""<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
  <style>
    * {{ margin: 0; padding: 0; box-sizing: border-box; }}
    body {{
      font-family: Inter, system-ui, sans-serif;
      background: #f0f0f0;
      padding: 20px;
      display: flex;
      justify-content: center;
      align-items: center;
      min-height: 100vh;
    }}
    .card {{
      position: relative;
      display: flex;
      flex-direction: column;
      width: 380px;
      height: 720px;
      overflow: hidden;
      border-radius: 28px;
      background: {theme["card_bg"]};
      color: {theme["text"]};
      text-align: center;
      box-shadow: 0 18px 48px rgba(15,23,42,0.14);
    }}
  </style>
</head>
<body>
  <div class="card">
    {wave_html}
    <div style="position:relative;z-index:1;display:flex;align-items:center;justify-content:space-between;padding:24px 24px 0;">
      {brand_html}
      {qr_html}
    </div>
    <div style="position:relative;z-index:1;display:flex;flex:1;min-height:0;flex-direction:column;align-items:center;
                padding:24px 32px 32px;">
      <div style="padding:3px;border-radius:9999px;background:{theme["ring"]};
                  box-shadow:0 10px 28px rgba(0,0,0,0.12);">
        <img src="{avatar_src}" alt="{name}" width="124" height="124"
             style="display:block;width:124px;height:124px;border-radius:9999px;object-fit:cover;" />
      </div>
      <h1 style="margin-top:20px;font-size:26px;font-weight:600;line-height:1.15;letter-spacing:-0.03em;
                 color:{theme["name"]};">{name}</h1>
      {title_html}
      {company_html}
      {bio_html}
      {tags_html}
      {icons_html}
      <div style="margin-top:auto;width:100%;max-width:276px;padding-top:28px;">
        <div style="width:100%;border-radius:9999px;padding:13px 20px;font-size:15px;font-weight:600;
                    letter-spacing:-0.01em;background:{theme["cta_bg"]};color:{theme["cta_color"]};">
          {html.escape(theme["primary_label"])}
        </div>
        {secondary_html}
        {footer_html}
      </div>
    </div>
  </div>
</body>
</html>"""


# ---------------------------------------------------------------------------
# Template 25 — Profile cover
# ---------------------------------------------------------------------------

def _build_profile_cover(card_data, qr_value, colors):
    """Dark profile page: cover, identity card, bio, social icons."""
    accent = colors.get("tertiary") or "#D4F34A"
    name_raw = card_data.get("full_name") or "Your Name"
    name = html.escape(name_raw)
    title = html.escape(card_data.get("designation") or "")
    company_raw = card_data.get("company_name") or ""
    company = html.escape(company_raw)
    bio = html.escape((card_data.get("bio") or "").strip())
    logo = (card_data.get("company_logo") or "").strip()
    cover = (colors.get("_banner_url") or card_data.get("banner_image_url") or "").strip()
    primary_hex = (colors.get("primary") or "111111").lstrip("#") or "111111"
    avatar_src = html.escape(_avatar_url(card_data, primary_hex))
    qr_src = _qr_data_url(qr_value, 52, "#000") if (qr_value or "").strip() else ""
    icons = _role_social_rows(card_data)

    if cover:
        hero = (
            f'<img src="{html.escape(cover)}" alt="" '
            f'style="width:100%;height:248px;object-fit:cover;display:block;" />'
        )
    else:
        hero = (
            '<div style="height:248px;background:linear-gradient(165deg,#5c5348 0%,#2a2622 38%,#141414 100%);"></div>'
        )
    qr_html = (
        f'<div style="position:absolute;top:12px;right:12px;background:#fff;border-radius:12px;padding:4px;">'
        f'<img src="{qr_src}" width="52" height="52" alt="QR" /></div>'
        if qr_src
        else ""
    )
    title_html = (
        f'<p style="margin:8px 0 0;font-size:13px;line-height:1.35;color:#6b7280;">{title}</p>'
        if title
        else ""
    )
    if logo:
        brand_html = (
            f'<img src="{html.escape(logo)}" alt="" '
            f'style="height:24px;max-width:160px;object-fit:contain;object-position:left;margin-top:12px;" />'
        )
    elif company:
        brand_html = (
            f'<p style="margin:12px 0 0;font-size:16px;font-weight:800;letter-spacing:-0.03em;">{company}</p>'
        )
    else:
        brand_html = ""
    bio_html = (
        f'<section style="margin:12px 12px 0;border-radius:16px;background:#fff;padding:16px;">'
        f'<h2 style="font-size:18px;font-weight:600;letter-spacing:-0.02em;">Bio</h2>'
        f'<p style="margin-top:8px;font-size:14px;line-height:1.55;color:#1f2937;white-space:pre-wrap;">{bio}</p>'
        f'</section>'
        if bio
        else ""
    )
    icons_html = ""
    if icons:
        chips = "".join(
            f'<span style="display:flex;align-items:center;justify-content:center;width:44px;height:44px;'
            f'border-radius:12px;background:#f3f4f6;">{_icon_svg(_social_icon_key(kind), "#111111", 18)}</span>'
            for kind, _url in icons
        )
        icons_html = (
            f'<section style="margin:12px 12px 0;border-radius:16px;background:#fff;padding:16px;">'
            f'<h2 style="font-size:18px;font-weight:600;letter-spacing:-0.02em;">Social</h2>'
            f'<div style="margin-top:12px;display:flex;flex-wrap:wrap;gap:8px;">{chips}</div></section>'
        )

    return f"""<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700;800&display=swap" rel="stylesheet">
  <style>
    * {{ margin: 0; padding: 0; box-sizing: border-box; }}
    body {{
      font-family: Inter, system-ui, sans-serif;
      background: #f0f0f0;
      padding: 20px;
      display: flex;
      justify-content: center;
    }}
    .card {{
      width: 380px;
      min-height: 920px;
      background: #111111;
      color: #111;
      overflow: hidden;
      padding-bottom: 16px;
    }}
  </style>
</head>
<body>
  <div class="card">
    <div style="position:relative;height:248px;overflow:hidden;">
      {hero}
      {qr_html}
    </div>
    <section style="position:relative;z-index:1;margin:-32px 12px 0;border-radius:16px;background:#fff;padding:16px;
                    box-shadow:0 8px 24px rgba(0,0,0,0.18);">
      <div style="display:flex;align-items:flex-start;gap:12px;">
        <div style="min-width:0;flex:1;">
          <h1 style="font-size:28px;font-weight:700;line-height:1.05;letter-spacing:-0.03em;">{name}</h1>
          {title_html}
          {brand_html}
        </div>
        <img src="{avatar_src}" alt="{name}" width="108" height="132"
             style="width:108px;height:132px;object-fit:cover;border-radius:12px;background:#f3f4f6;" />
      </div>
      <div style="display:flex;gap:8px;margin-top:16px;">
        <div style="flex:1;height:44px;border-radius:12px;background:{accent};color:#111;font-size:14px;font-weight:600;
                    display:flex;align-items:center;justify-content:center;">Exchange contact</div>
        <div style="flex:1;height:44px;border-radius:12px;border:1px solid #e5e7eb;background:#fff;color:#111;
                    font-size:14px;font-weight:600;display:flex;align-items:center;justify-content:center;">Save contact</div>
      </div>
    </section>
    {bio_html}
    {icons_html}
  </div>
</body>
</html>"""


# ---------------------------------------------------------------------------
# Template 26 — Event Connect
# ---------------------------------------------------------------------------

_EVENT_CONNECT_SKIP = {
    "department",
    "accreditations",
    "event",
    "event_date",
    "phone",
    "address",
    "location",
    "email",
}

_EVENT_ICON_CALENDAR = (
    '<svg xmlns="http://www.w3.org/2000/svg" width="17" height="17" viewBox="0 0 24 24" '
    'fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">'
    '<path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/>'
    '<path d="M3 10h18"/></svg>'
)
_EVENT_ICON_PIN = (
    '<svg xmlns="http://www.w3.org/2000/svg" width="17" height="17" viewBox="0 0 24 24" '
    'fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">'
    '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>'
)


def _mix_white(hex_color, amount=0.45):
    raw = str(hex_color or "").lstrip("#")
    if len(raw) != 6:
        return "#F8D3FF"

    def channel(index):
        value = int(raw[index : index + 2], 16)
        return round(value + (255 - value) * amount)

    return "#{:02x}{:02x}{:02x}".format(channel(0), channel(2), channel(4))


def _event_connect_tags(value, limit=6):
    parts = []
    for chunk in re.split(r"[,·|/]", str(value or "")):
        text = chunk.strip()
        if text:
            parts.append(html.escape(text))
        if len(parts) >= limit:
            break
    return parts


def _event_connect_social(card_data, kind):
    for link in card_data.get("social_links") or []:
        if (link.get("type") or "").lower() == kind:
            return (link.get("url") or "").strip()
    return ""


def _event_connect_titles(card_data):
    designation = (card_data.get("designation") or "").strip()
    parts = [part.strip() for part in designation.split("|") if part.strip()]
    company = (card_data.get("company_name") or "").strip()
    if len(parts) >= 2:
        return parts[:2]
    if parts and company and company.lower() != parts[0].lower():
        return [parts[0], company]
    if parts:
        return parts
    if company:
        return [company]
    return []


def _build_event_connect(card_data, colors, qr_value=""):
    """Portrait event card — wave header, chips, and connect button."""
    accent = colors.get("primary") or "#750cff"
    lilac = colors.get("tertiary") or "#eddfff"
    wave_start = colors.get("waveStart") or "#B5A8FE"
    wave_end = colors.get("waveEnd") or "#FFBEE7"
    if wave_start.lower() == "#b5a8fe" and wave_end.lower() == "#ffbee7":
        ring = "#F8D3FF"
    else:
        ring = _mix_white(wave_end, 0.45)
    name_raw = card_data.get("full_name") or "Your Name"
    name = html.escape(name_raw)
    primary_hex = accent.lstrip("#") or "750cff"
    avatar_src = html.escape(_avatar_url(card_data, primary_hex))
    titles = [html.escape(part) for part in _event_connect_titles(card_data)]
    event_raw = (card_data.get("card_title") or _event_connect_social(card_data, "event")).strip()
    if event_raw and not event_raw.lower().startswith("attending"):
        event_raw = f"Attending {event_raw}"
    attending = html.escape(event_raw)
    location = html.escape((card_data.get("location") or "").strip())
    date = html.escape(_event_connect_social(card_data, "event_date"))
    interests = _event_connect_tags(_event_connect_social(card_data, "department"))
    meeting = _event_connect_tags(_event_connect_social(card_data, "accreditations"))
    footer_raw = (card_data.get("bio") or "").strip() or (
        "Great Conversations lead to greater opportunities"
    )
    footer = html.escape(footer_raw)
    custom = ""
    design = card_data.get("qr_design") or {}
    if isinstance(design, dict):
        custom = (design.get("destination") or "").strip()
    payload = custom or (qr_value or "")
    qr_html = ""
    if payload.strip():
        qr_src = _qr_data_url(payload, 120, "#000", transparent=True)
        qr_html = (
            f'<img src="{qr_src}" width="120" height="120" alt="QR" style="display:block;" />'
        )
    lead = card_data.get("lead_capture") or card_data.get("lead_capture_config") or {}
    if not isinstance(lead, dict):
        lead = {}
    show_lead = bool(lead.get("enabled"))
    connect_label = html.escape((lead.get("cta_label") or "").strip() or "Connect")
    if show_lead:
        buttons_html = (
            f'<div style="height:40px;border-radius:999px;background:{html.escape(accent)};'
            f'color:#fff;font-size:14px;font-weight:400;display:flex;align-items:center;'
            f'justify-content:center;">{connect_label}</div>'
            f'<div style="height:40px;border-radius:999px;background:#fff;color:{html.escape(accent)};'
            f'border:1px solid {html.escape(accent)};font-size:14px;font-weight:400;display:flex;'
            f'align-items:center;justify-content:center;">Save Contact</div>'
        )
    else:
        buttons_html = (
            f'<div style="height:40px;border-radius:999px;background:{html.escape(accent)};'
            f'color:#fff;font-size:14px;font-weight:400;display:flex;align-items:center;'
            f'justify-content:center;">Save Contact</div>'
        )

    title_html = ""
    if titles:
        divider = (
            '<span style="display:inline-block;width:3px;height:21px;border-radius:1px;'
            'background:#e3e3e3;"></span>'
            if len(titles) > 1
            else ""
        )
        second = (
            f"{divider}<span>{titles[1]}</span>" if len(titles) > 1 else ""
        )
        title_html = (
            '<div style="display:flex;align-items:center;gap:10px;margin-top:12px;'
            'font-size:16px;font-weight:500;color:rgba(0,0,0,0.6);">'
            f"<span>{titles[0]}</span>{second}</div>"
        )

    event_html = ""
    if attending or location or date:
        meta = ""
        if location or date:
            bits = []
            if location:
                bits.append(
                    f'<span style="display:flex;align-items:center;gap:6px;min-width:0;">'
                    f"{_EVENT_ICON_PIN}<span>{location}</span></span>"
                )
            if date:
                bits.append(
                    f'<span style="display:flex;align-items:center;gap:6px;min-width:0;">'
                    f"{_EVENT_ICON_CALENDAR}<span>{date}</span></span>"
                )
            meta = (
                '<div style="display:flex;align-items:center;gap:16px;margin-top:8px;'
                'font-size:12px;color:rgba(0,0,0,0.6);">'
                + "".join(bits)
                + "</div>"
            )
        heading = (
            f'<p style="margin:0;font-size:16px;font-weight:600;color:{html.escape(accent)};">{attending}</p>'
            if attending
            else ""
        )
        event_html = (
            f'<div style="margin:16px 18px 0;border-radius:5px;background:{html.escape(lilac)};'
            f'padding:10px 15px;">{heading}{meta}</div>'
        )

    def chips(label, tags, background):
        if not tags:
            return ""
        pills = "".join(
            f'<span style="display:inline-flex;align-items:center;height:34px;border-radius:999px;'
            f"background:{background};padding:0 12px;font-size:13px;color:rgba(0,0,0,0.6);\">{tag}</span>"
            for tag in tags
        )
        return (
            '<div style="margin:16px 18px 0;">'
            f'<p style="margin:0 0 10px;font-size:16px;font-weight:600;">{label}</p>'
            f'<div style="display:flex;flex-wrap:wrap;gap:8px;">{pills}</div></div>'
        )

    icon_bits = []
    extra_rows = []
    for link in card_data.get("social_links") or []:
        kind = (link.get("type") or "").lower()
        url = (link.get("url") or "").strip()
        if not url or kind in _EVENT_CONNECT_SKIP:
            continue
        if kind == "whatsapp":
            icon = (
                '<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" '
                f'fill="none" stroke="{html.escape(accent)}" stroke-width="2" stroke-linecap="round" '
                'stroke-linejoin="round"><path d="M3 21l1.6-4.6A8.5 8.5 0 1 1 7.6 19.4L3 21z"/>'
                '<path d="M8.5 10.2c.2 1.6 1.6 3 3.2 3.4"/></svg>'
            )
        else:
            icon = _icon_svg(_social_icon_key(kind), accent, 22)
        custom_label = (link.get("label") or "").strip()
        if custom_label:
            link_label = custom_label
        elif kind == "twitter":
            link_label = "X"
        elif kind == "whatsapp":
            link_label = "WhatsApp"
        else:
            link_label = _SOCIAL_TYPE_LABELS.get(kind) or (
                kind[:1].upper() + kind[1:] if kind else "Link"
            )
        icon_box = (
            f'<span style="display:flex;width:40px;height:40px;align-items:center;justify-content:center;'
            f'border-radius:6px;background:{html.escape(lilac)};color:{html.escape(accent)};">{icon}</span>'
        )
        icon_bits.append(icon_box)
        extra_rows.append(
            f'<a style="display:flex;align-items:center;gap:12px;text-decoration:none;color:inherit;">'
            f'{icon_box}'
            f'<span style="font-size:14px;color:rgba(0,0,0,0.6);">{html.escape(link_label)}</span>'
            f'</a>'
        )
    primary_bits = icon_bits[:4]
    extra_bits = extra_rows[4:]
    icons_html = ""
    if primary_bits:
        icons_html = (
            '<div style="display:flex;justify-content:center;gap:40px;margin-top:20px;">'
            + "".join(primary_bits)
            + "</div>"
        )
    extra_icons_html = ""
    if extra_bits:
        extra_icons_html = (
            '<div style="display:flex;flex-direction:column;align-items:flex-start;gap:12px;'
            'margin:16px 18px 24px;">'
            + "".join(extra_bits)
            + "</div>"
        )

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600&display=swap" />
  <style>
    * {{ box-sizing: border-box; }}
    body {{
      margin: 0;
      background: #fff;
      font-family: Poppins, system-ui, sans-serif;
    }}
    .card {{
      position: relative;
      width: 380px;
      min-height: 760px;
      background: #fff;
      color: #000;
      overflow: hidden;
    }}
  </style>
</head>
<body>
  <div class="card">
    <div style="position:relative;height:196px;overflow:hidden;">
      <div style="transform:scale(0.88372);transform-origin:top left;">
        <svg width="430" height="222" viewBox="0 0 430 222" fill="none" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="none">
          <path d="M166.776 138.843C166.776 138.843 34.6612 154.682 0 126.963V0H430V222C430 222 239.447 194.281 166.776 138.843Z" fill="url(#event-connect-wave)"/>
          <defs>
            <linearGradient id="event-connect-wave" x1="215" y1="0" x2="215" y2="222" gradientUnits="userSpaceOnUse">
              <stop stop-color="{html.escape(wave_start)}"/>
              <stop offset="1" stop-color="{html.escape(wave_end)}"/>
            </linearGradient>
          </defs>
        </svg>
      </div>
      <div style="position:absolute;left:31px;top:43px;width:136px;height:136px;border-radius:999px;background:{html.escape(ring)};display:flex;align-items:center;justify-content:center;">
        <img src="{avatar_src}" alt="{name}" width="104" height="104"
             style="width:104px;height:104px;border-radius:999px;object-fit:cover;background:#fff;" />
      </div>
    </div>
    {"" if not qr_html else f'<div style="position:absolute;right:20px;top:102px;width:120px;height:120px;border-radius:16px;background:#fff;overflow:hidden;">{qr_html}</div>'}
    <div style="padding:4px 31px 0;">
      <h1 style="margin:0;font-size:24px;font-weight:600;line-height:normal;">{name}</h1>
      {title_html}
    </div>
    {event_html}
    {chips("I'm interested in", interests, html.escape(lilac))}
    {chips("Looking to meet", meeting, "#eaf4fd")}
    {icons_html}
    <div style="margin:20px 18px 0;display:flex;flex-direction:column;gap:8px;">
      {buttons_html}
    </div>
    <p style="margin:16px auto {('0' if extra_bits else '24px')};max-width:260px;text-align:center;font-size:16px;font-weight:500;line-height:normal;color:rgba(0,0,0,0.6);">{footer}</p>
    {extra_icons_html}
  </div>
</body>
</html>"""


# ---------------------------------------------------------------------------
# Public entry point
# ---------------------------------------------------------------------------

def build_card_html(card_data, qr_value, layout_id="template-13", colors=None, banner_image_url=None):
    """
    Build and return an HTML string for the given card_data and layout.

    Args:
        card_data:        dict with keys: full_name, designation, company_name, phone_number,
                          phone_country_code, work_email, website, address, avatar_url,
                          company_logo, social_links (list of {type, url})
        qr_value:         str — URL or text to encode in the QR code
        layout_id:        one of template-13 … template-18
        colors:           optional dict to override DEFAULT_COLORS entries
        banner_image_url: optional URL for banner background image (portrait templates)
    """
    defaults = DEFAULT_COLORS.get(layout_id, DEFAULT_COLORS["template-13"])
    merged = {**defaults, **(colors or {})}
    if banner_image_url:
        merged["_banner_url"] = banner_image_url

    if layout_id == "template-15":
        return _build_template_15_portrait(card_data, qr_value, merged, layout_id)
    if layout_id == "template-13":
        return _build_portrait_card(card_data, qr_value, merged, layout_id, qr_position="top")
    if layout_id == "template-14":
        return _build_portrait_card(card_data, qr_value, merged, layout_id, qr_position="bottom")
    if layout_id in ("template-21", "template-22", "template-23", "template-24"):
        variant = {
            "template-21": "professional",
            "template-22": "executive",
            "template-23": "consultant",
            "template-24": "investor",
        }[layout_id]
        return _build_role_portrait(card_data, qr_value, merged, variant)
    if layout_id == "template-25":
        return _build_profile_cover(card_data, qr_value, merged)
    if layout_id == "template-26":
        return _build_event_connect(card_data, merged, qr_value)
    if layout_id == "template-17":
        return _build_landscape_dark(card_data, qr_value, merged, layout_id)
    if layout_id == "template-16":
        return _build_landscape_split(card_data, qr_value, merged, layout_id, is_golden=True, hide_avatar=True)
    if layout_id == "template-18":
        return _build_landscape_split(card_data, qr_value, merged, layout_id, is_golden=False)

    # Fallback
    return _build_portrait_card(card_data, qr_value, merged, layout_id, qr_position="top")