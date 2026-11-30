"""QR image helpers for attendee passes and registration emails."""

from __future__ import annotations

import base64
import io
import re

import qrcode
from qrcode.constants import ERROR_CORRECT_M

from apps.qr.utils import build_badge_qr_public_url

# Resend inline attachment id — referenced as src="cid:attendee-pass-qr"
BADGE_QR_CONTENT_ID = "attendee-pass-qr"

_BADGE_QR_IMG_STYLE = (
    "display:block;margin:16px auto;border-radius:12px;border:1px solid #e2e8f0;"
)


def render_badge_qr_png(value: str, *, size: int = 220) -> bytes:
    """PNG bytes encoding the given text (the attendee pass code)."""
    qr = qrcode.QRCode(
        version=1,
        box_size=6,
        border=2,
        error_correction=ERROR_CORRECT_M,
    )
    qr.add_data(value)
    qr.make(fit=True)
    img = qr.make_image(fill_color="#0f172a", back_color="white")
    img = img.resize((size, size))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def generate_qr_data_url(value: str, *, size: int = 220) -> str:
    """Return a PNG data URL (avoid in emails — many clients block data: images)."""
    encoded = base64.b64encode(render_badge_qr_png(value, size=size)).decode("ascii")
    return f"data:image/png;base64,{encoded}"


def build_badge_qr_img_html(qr_url: str, *, width: int = 180) -> str:
    if not (qr_url or "").strip():
        return ""
    safe_url = qr_url.strip().replace('"', "%22")
    return (
        f'<img src="{safe_url}" alt="Check-in QR code" width="{width}" '
        f'height="{width}" style="{_BADGE_QR_IMG_STYLE}" />'
    )


def build_badge_qr_cid_src() -> str:
    return f"cid:{BADGE_QR_CONTENT_ID}"


def build_badge_pass_link_html(badge_url: str) -> str:
    """Clickable pass link — works when email clients block images."""
    url = (badge_url or "").strip()
    if not url:
        return ""
    safe_url = url.replace('"', "%22")
    return (
        '<p style="text-align:center;margin:16px 0 8px;">'
        f'<a href="{safe_url}" style="display:inline-block;padding:12px 24px;'
        "background-color:#006aff;color:#ffffff;text-decoration:none;"
        'font-weight:600;border-radius:8px;">View your check-in pass</a>'
        "</p>"
        '<p style="text-align:center;margin:0 0 8px;font-size:14px;color:#475569;">'
        f"Can't see the QR code? <a href=\"{safe_url}\" style=\"color:#006aff;\">"
        "Open your pass here</a>."
        "</p>"
        '<p style="text-align:center;margin:0;font-size:12px;color:#94a3b8;'
        f'word-break:break-all;">{url}</p>'
    )


def build_badge_pass_block_html(badge_url: str, *, qr_img_html: str = "") -> str:
    """Full check-in block: optional QR image + always-visible pass link."""
    url = (badge_url or "").strip()
    if not url:
        return ""
    qr_block = qr_img_html or ""
    return (
        '<div style="text-align:center;margin:32px 0;padding:24px;background:#f8fafc;'
        'border-radius:12px;border:1px solid #e2e8f0;">'
        '<p style="margin:0 0 16px;font-size:15px;font-weight:600;color:#0f172a;">'
        "Your check-in pass</p>"
        f"{qr_block}"
        f"{build_badge_pass_link_html(url)}"
        "</div>"
    )


def build_attendee_badge_email_fields(
    badge_url: str,
    *,
    badge_slug: str = "",
    event_id: str = "",
) -> dict:
    """
    Context fields for registration emails.

    QR is referenced via CID so it is embedded in the email (not fetched from API).
    """
    url = (badge_url or "").strip()
    if not url:
        return {}

    cid_img = build_badge_qr_img_html(build_badge_qr_cid_src())
    slug = (badge_slug or "").strip()
    event_key = (str(event_id) if event_id else "").strip()
    return {
        "badge_url": url,
        # What the QR encodes: the bare pass code, not the link.
        "badge_code": slug,
        "badge_qr_url": (
            build_badge_qr_public_url(event_key, slug)
            if event_key and slug
            else ""
        ),
        "badge_qr_html": cid_img,
        "badge_link_html": build_badge_pass_link_html(url),
        "badge_pass_html": build_badge_pass_block_html(url, qr_img_html=cid_img),
    }


def use_hosted_badge_qr(html: str, context: dict) -> str:
    """
    Point the QR <img> at the public PNG instead of the inline ``cid:`` image.

    ``cid:attendee-pass-qr`` only renders when the PNG travels with the email as
    an inline attachment, which only the Resend path adds. Mailbox sends
    (Gmail/Outlook/SMTP) carry no attachment, so the QR showed as a broken
    image. The hosted URL works in every client that loads remote images.
    """
    if not html:
        return html
    qr_url = (context.get("badge_qr_url") or "").strip()
    cid_src = build_badge_qr_cid_src()
    if not qr_url or cid_src not in html:
        return html
    return html.replace(cid_src, qr_url.replace('"', "%22"))


def inline_badge_qr_attachment(qr_value: str) -> dict:
    """Resend inline PNG attachment for the attendee pass QR (encodes the pass code)."""
    return {
        "filename": "check-in-qr.png",
        "content": list(render_badge_qr_png(qr_value)),
        "content_id": BADGE_QR_CONTENT_ID,
    }


def ensure_badge_pass_link_in_html(html: str, badge_url: str) -> str:
    """Inject pass link when template only includes a QR image."""
    url = (badge_url or "").strip()
    if not url:
        return html
    if _has_badge_pass_block(html, url):
        return html

    link_html = build_badge_pass_link_html(url)
    img_match = re.search(r'<img[^>]+alt="Check-in QR code"[^>]*>', html, re.I)
    if img_match:
        pos = img_match.end()
        return html[:pos] + link_html + html[pos:]
    return html + link_html


def _has_badge_pass_block(html: str, badge_url: str) -> bool:
    url = (badge_url or "").strip()
    if not url:
        return False
    if f'href="{url}"' in html or f"href='{url}'" in html:
        return True
    return "View your check-in pass" in html


def _html_has_badge_signal(html: str, context: dict) -> bool:
    """True when the template already references a check-in pass / QR."""
    if not html:
        return False
    cid_src = build_badge_qr_cid_src()
    if cid_src in html:
        return True
    if "Check-in QR code" in html or "Your check-in pass" in html:
        return True
    qr_url = (context.get("badge_qr_url") or "").strip()
    if qr_url and qr_url in html:
        return True
    badge_url = (context.get("badge_url") or "").strip()
    if badge_url and badge_url in html:
        return True
    return False


def _strip_naked_cid_badge_qr(html: str) -> str:
    """
    Remove plain-text cid: references left when the rich-text editor strips <img> tags.
    """
    cid_src = build_badge_qr_cid_src()
    if f'src="{cid_src}"' in html or f"src='{cid_src}'" in html:
        # Still remove duplicate naked text outside img tags.
        html = re.sub(
            rf"(?<!src=\")(?<!src='){re.escape(cid_src)}",
            "",
            html,
        )
        return html
    return re.sub(rf"\s*{re.escape(cid_src)}\s*", " ", html)


def embed_badge_qr_in_html(html: str, context: dict) -> str:
    """
    Ensure badge QR renders as an image in HTML email bodies.

    Fixes templates that inserted {badge_qr_url} as plain text instead of an
    <img src="..."> tag, and deduplicates pass blocks.

    A full check-in pass is never added by default. It is only completed when
    the template already references a pass or QR.
    """
    if not html:
        return html

    badge_url = (context.get("badge_url") or "").strip()
    cid_src = build_badge_qr_cid_src()
    qr_url = (context.get("badge_qr_url") or "").strip()
    qr_html = (context.get("badge_qr_html") or "").strip()
    had_badge_signal = _html_has_badge_signal(html, context)

    html = _strip_naked_cid_badge_qr(html)

    has_qr_img = bool(
        re.search(rf'<img[^>]+src=["\']{re.escape(cid_src)}["\']', html, re.I)
    )
    has_pass_block = _has_badge_pass_block(html, badge_url)

    if qr_url and (f'src="{qr_url}"' in html or f"src='{qr_url}'" in html):
        html = html.replace(
            build_badge_qr_img_html(qr_url),
            build_badge_qr_img_html(cid_src),
        )
    elif (
        qr_url
        and qr_url in html
        and not has_qr_img
        and not (qr_html and qr_html in html)
    ):
        html = html.replace(qr_url, build_badge_qr_img_html(cid_src), 1)
        has_qr_img = True
    elif not has_qr_img and not (qr_html and qr_html in html):
        data_url_match = re.search(
            r"data:image/png;base64,[A-Za-z0-9+/=\s]{80,}",
            html,
        )
        if data_url_match and 'src="data:image/png' not in html:
            raw = data_url_match.group(0).strip()
            html = html.replace(
                raw,
                build_badge_qr_img_html(cid_src),
                1,
            )
            has_qr_img = True

    if badge_url and not has_pass_block:
        if has_qr_img:
            html = ensure_badge_pass_link_in_html(html, badge_url)
        elif had_badge_signal:
            block = (context.get("badge_pass_html") or "").strip()
            if not block:
                block = build_badge_pass_block_html(
                    badge_url,
                    qr_img_html=build_badge_qr_img_html(cid_src),
                )
            html = f"{html}\n{block}"

    return html
