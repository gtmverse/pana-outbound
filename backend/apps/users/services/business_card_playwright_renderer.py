"""
Playwright-based business card renderer.
Screenshots HTML card for pixel-perfect output matching web templates.
"""

import math
import os
import tempfile

from .business_card_html_builder import build_card_html

# Card dimensions per template (width, height) in CSS pixels
CARD_DIMENSIONS = {
    "template-13": (380, 640),
    "template-14": (380, 640),
    "template-15": (380, 980),
    "template-16": (600, 380),
    "template-17": (600, 380),
    "template-18": (600, 380),
    "template-21": (380, 720),
    "template-22": (380, 720),
    "template-23": (380, 720),
    "template-24": (380, 720),
    "template-25": (380, 980),
    "template-26": (380, 760),
}


def render_business_card_playwright(
    card_data,
    qr_value,
    layout_id="template-13",
    colors=None,
    banner_image_url=None,
    scale=2,
):
    """
    Render business card to PNG bytes using Playwright.

    Args:
        card_data: dict with full_name, designation, company_name, etc.
        qr_value: URL for QR code
        layout_id: template-13 .. template-18
        colors: dict with background, primary, secondary, tertiary
        banner_image_url: optional banner URL
        scale: output scale (2 = 2x resolution)

    Returns:
        bytes: PNG image data
    """
    from playwright.sync_api import sync_playwright

    card_w, card_h = CARD_DIMENSIONS.get(layout_id, (600, 400))

    # Add padding so the card isn't flush against the viewport edge
    padding = 40
    viewport_w = card_w + padding * 2
    viewport_h = card_h + padding * 2

    # Build HTML - override body padding to match our padding value
    html_content = build_card_html(
        card_data=card_data,
        qr_value=qr_value,
        layout_id=layout_id,
        colors=colors,
        banner_image_url=banner_image_url,
    )

    # Inject a style override so body padding exactly matches our padding,
    # and the card won't be clipped by the viewport.
    style_override = f"""
    <style>
      html, body {{
        margin: 0 !important;
        padding: {padding}px !important;
        width: {viewport_w}px !important;
        min-height: {viewport_h}px !important;
        display: flex !important;
        justify-content: center !important;
        align-items: center !important;
        background: #f0f0f0 !important;
        overflow: visible !important;
      }}
    </style>
    """
    # Insert before </head>
    if "</head>" in html_content:
        html_content = html_content.replace("</head>", style_override + "</head>", 1)
    else:
        html_content = style_override + html_content

    with tempfile.NamedTemporaryFile(suffix=".html", delete=False, mode="w", encoding="utf-8") as f:
        f.write(html_content)
        html_path = f.name

    file_url = "file:///" + os.path.abspath(html_path).replace("\\", "/")

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            try:
                page = browser.new_page(
                    viewport={"width": viewport_w, "height": viewport_h},
                    device_scale_factor=scale,
                )
                page.goto(file_url, wait_until="networkidle", timeout=15000)

                # Wait for fonts and final paint
                page.evaluate("document.fonts.ready")
                page.wait_for_timeout(500)

                card_el = page.locator(".card").first
                card_el.wait_for(state="visible", timeout=5000)

                # Portrait cards use min-height:600px but grow with many contact rows.
                # The initial viewport is only card_h + 2*padding; Playwright clips any
                # screenshot region to the viewport, so the bottom was cropped. Expand
                # the viewport to fit the full document (then re-measure .card).
                scroll = page.evaluate(
                    """() => ({
                    w: Math.max(
                        document.documentElement.scrollWidth,
                        document.body ? document.body.scrollWidth : 0,
                    ),
                    h: Math.max(
                        document.documentElement.scrollHeight,
                        document.body ? document.body.scrollHeight : 0,
                    ),
                })"""
                )
                need_w = int(math.ceil(max(viewport_w, scroll.get("w", viewport_w))))
                need_h = int(math.ceil(max(viewport_h, scroll.get("h", viewport_h))))
                if need_w != viewport_w or need_h != viewport_h:
                    page.set_viewport_size({"width": need_w, "height": need_h})
                    page.wait_for_timeout(150)

                box = card_el.bounding_box()

                if box is None:
                    # Fallback: screenshot the whole page clipped to design size (may clip tall cards)
                    png_bytes = page.screenshot(
                        type="png",
                        clip={
                            "x": padding,
                            "y": padding,
                            "width": card_w,
                            "height": card_h,
                        },
                    )
                else:
                    # Screenshot using explicit clip from bounding box (full card height)
                    png_bytes = page.screenshot(
                        type="png",
                        clip={
                            "x": box["x"],
                            "y": box["y"],
                            "width": box["width"],
                            "height": box["height"],
                        },
                    )

                return png_bytes
            finally:
                browser.close()
    finally:
        try:
            os.unlink(html_path)
        except OSError:
            pass