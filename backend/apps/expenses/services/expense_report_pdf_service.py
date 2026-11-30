"""
Expense Report PDF Service - generates a combined expense report as PDF.
"""

import logging
import os
import re
from io import BytesIO
from datetime import datetime
from typing import Optional
from xml.sax.saxutils import escape

import requests
from PIL import Image as PILImage
from reportlab.lib import colors
from reportlab.lib.enums import TA_RIGHT
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import inch
from reportlab.pdfbase.pdfmetrics import stringWidth
from reportlab.platypus import (
    SimpleDocTemplate,
    Paragraph,
    Spacer,
    Table,
    TableStyle,
    Image,
)

logger = logging.getLogger(__name__)

from ..models import Expense
from ..models.expense import ExpenseStatus
from .expense_roi_service import (
    get_workspace_expense_summary,
    get_event_expense_summary,
    get_expenses_without_event_summary,
    get_category_totals,
)

# Usable content width for letter with 0.75" side margins (must match SimpleDocTemplate)
_INNER_WIDTH = 7.0 * inch

_LOGO_MAX_W = 1.45 * inch
_LOGO_MAX_H = 0.55 * inch

_ACCENT_HEX = re.compile(r"^#[0-9A-Fa-f]{6}$")


def _header_bg_from_accent(hex_str: Optional[str]):
    """Light tint of accent for table header rows (readability on white)."""
    if not hex_str or not _ACCENT_HEX.match(hex_str.strip()):
        return colors.HexColor("#f3f4f6")
    h = hex_str.strip().lstrip("#")
    r, g, b = (int(h[i : i + 2], 16) for i in (0, 2, 4))
    lr = int(r * 0.14 + 255 * 0.86)
    lg = int(g * 0.14 + 255 * 0.86)
    lb = int(b * 0.14 + 255 * 0.86)
    return colors.Color(lr / 255.0, lg / 255.0, lb / 255.0)


def _fmt_currency(value, currency_code="USD"):
    """Format number using workspace ISO currency code (no locale dependency)."""
    code = (currency_code or "USD").strip().upper()
    if len(code) != 3:
        code = "USD"
    try:
        return f"{code} {float(value):,.2f}"
    except (TypeError, ValueError):
        return f"{code} 0.00"


def _p(text, style):
    """Safe Paragraph from plain text (escapes XML)."""
    return Paragraph(escape(str(text)), style)


# Horizontal padding in points (matches LEFTPADDING + RIGHTPADDING on expense tables)
_CELL_HPADDING_PT = 8.0


def _ellipsize_to_width(
    text,
    max_width_pt: float,
    font_name: str = "Helvetica",
    font_size: int = 8,
    ellipsis: str = "…",
):
    """
    Truncate plain text so it fits in max_width_pt (including ellipsis).
    Avoids overflow when ReportLab cannot break long tokens in table cells.
    """
    if max_width_pt <= 0:
        return ellipsis
    s = (str(text) if text is not None else "").strip() or "—"
    if stringWidth(s, font_name, font_size) <= max_width_pt:
        return s
    ell_w = stringWidth(ellipsis, font_name, font_size)
    if ell_w > max_width_pt:
        return ""
    i = len(s)
    while i > 0:
        prefix = s[:i]
        if stringWidth(prefix, font_name, font_size) + ell_w <= max_width_pt:
            return prefix + ellipsis
        i -= 1
    return ellipsis


def _fetch_logo_bytes(logo) -> Optional[bytes]:
    """Download logo bytes from preview URL and/or S3."""
    if not logo:
        return None

    ext = (logo.extension_type or "").lower()
    if ext == "svg":
        return None

    if logo.preview_url:
        try:
            resp = requests.get(logo.preview_url, timeout=15)
            if resp.status_code == 200 and resp.content:
                return resp.content
        except Exception as e:
            logger.warning("Logo fetch via preview_url failed: %s", e)

    if logo.s3_key:
        bucket = os.getenv("AWS_S3_BUCKET_NAME")
        if bucket:
            try:
                import boto3

                s3 = boto3.client("s3", region_name=os.getenv("AWS_REGION", "us-east-1"))
                obj = s3.get_object(Bucket=bucket, Key=logo.s3_key)
                body = obj["Body"].read()
                if body:
                    return body
            except Exception as e:
                logger.warning("Logo fetch via S3 get_object failed: %s", e)

            region = os.getenv("AWS_REGION", "us-east-1")
            pub_url = f"https://{bucket}.s3.{region}.amazonaws.com/{logo.s3_key}"
            try:
                resp = requests.get(pub_url, timeout=15)
                if resp.status_code == 200 and resp.content:
                    return resp.content
            except Exception as e:
                logger.warning("Logo fetch via public S3 URL failed: %s", e)

    return None


def _get_logo_image(workspace):
    """
    Fetch workspace logo and return ReportLab Image flowable, or None if unavailable.
    Preserves aspect ratio within _LOGO_MAX_W x _LOGO_MAX_H.
    """
    if not workspace:
        return None
    logo = getattr(workspace, "logo", None)
    if not logo:
        return None

    data = _fetch_logo_bytes(logo)
    if not data:
        return None

    try:
        bio = BytesIO(data)
        pil_img = PILImage.open(bio)
        pil_img.load()
        iw, ih = pil_img.size
        if iw <= 0 or ih <= 0:
            return None
        aspect = ih / float(iw)
        draw_w = float(_LOGO_MAX_W)
        draw_h = draw_w * aspect
        if draw_h > float(_LOGO_MAX_H):
            draw_h = float(_LOGO_MAX_H)
            draw_w = draw_h / aspect
        bio.seek(0)
        return Image(bio, width=draw_w, height=draw_h)
    except Exception as e:
        logger.warning("Could not decode workspace logo for PDF: %s", e)
        return None


def _build_metrics_table(data, accent_hex=None):
    """Two-column metrics table (label | amount)."""
    if not data:
        return Table([["No data"]], colWidths=[_INNER_WIDTH])
    header_bg = _header_bg_from_accent(accent_hex)
    t = Table(data, colWidths=[4 * inch, 3 * inch], repeatRows=1)
    t.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), header_bg),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.HexColor("#374151")),
                ("ALIGN", (0, 0), (0, -1), "LEFT"),
                ("ALIGN", (1, 0), (1, -1), "RIGHT"),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTNAME", (0, 1), (-1, -1), "Helvetica"),
                ("FONTSIZE", (0, 0), (-1, -1), 9),
                ("BOTTOMPADDING", (0, 0), (-1, 0), 8),
                ("TOPPADDING", (0, 0), (-1, 0), 8),
                ("BOTTOMPADDING", (0, 1), (-1, -1), 6),
                ("TOPPADDING", (0, 1), (-1, -1), 6),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#e5e7eb")),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#fafafa")]),
            ]
        )
    )
    return t


def _build_category_table(data, accent_hex=None):
    """Category breakdown: name | amount | %"""
    if not data:
        return Table([["No data"]], colWidths=[_INNER_WIDTH])
    header_bg = _header_bg_from_accent(accent_hex)
    col_widths = [3.6 * inch, 2 * inch, 1.4 * inch]
    cat_inner = max(12.0, float(col_widths[0]) - _CELL_HPADDING_PT)
    trimmed = [data[0]]
    for row in data[1:]:
        if len(row) < 3:
            trimmed.append(row)
            continue
        trimmed.append(
            [
                _ellipsize_to_width(row[0], cat_inner, font_size=9),
                row[1],
                row[2],
            ]
        )
    t = Table(trimmed, colWidths=col_widths, repeatRows=1)
    t.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), header_bg),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.HexColor("#374151")),
                ("ALIGN", (0, 0), (0, -1), "LEFT"),
                ("ALIGN", (1, 0), (1, -1), "RIGHT"),
                ("ALIGN", (2, 0), (2, -1), "RIGHT"),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTNAME", (0, 1), (-1, -1), "Helvetica"),
                ("FONTSIZE", (0, 0), (-1, -1), 9),
                ("BOTTOMPADDING", (0, 0), (-1, 0), 8),
                ("TOPPADDING", (0, 0), (-1, 0), 8),
                ("BOTTOMPADDING", (0, 1), (-1, -1), 5),
                ("TOPPADDING", (0, 1), (-1, -1), 5),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#e5e7eb")),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#fafafa")]),
            ]
        )
    )
    return t


def _build_expense_lines_table(
    headers, body_rows, cell_style, amount_style, accent_hex=None
):
    """
    Expense line items with header row repeated on each page and word-wrapped text.
    body_rows: list of tuples (name, amount_str, date_str, category, status)
    """
    if not body_rows:
        return None
    header_bg = _header_bg_from_accent(accent_hex)
    header_style = ParagraphStyle(
        name="TableHeaderCell",
        parent=cell_style,
        fontName="Helvetica-Bold",
    )
    header_paras = [_p(h, header_style) for h in headers]
    data = [header_paras]
    col_widths = [2.35 * inch, 1.05 * inch, 0.85 * inch, 1.45 * inch, 1.3 * inch]
    # Usable inner width per column (points) for single-line ellipsis fit
    inner = [max(12.0, float(w) - _CELL_HPADDING_PT) for w in col_widths]

    for name, amt, date_s, cat, stat in body_rows:
        name_fit = _ellipsize_to_width(name, inner[0])
        amt_fit = _ellipsize_to_width(amt, inner[1])
        date_fit = _ellipsize_to_width(date_s, inner[2])
        cat_fit = _ellipsize_to_width(cat, inner[3])
        stat_fit = _ellipsize_to_width(stat, inner[4])
        data.append(
            [
                _p(name_fit, cell_style),
                _p(amt_fit, amount_style),
                _p(date_fit, cell_style),
                _p(cat_fit, cell_style),
                _p(stat_fit, cell_style),
            ]
        )
    t = Table(data, colWidths=col_widths, repeatRows=1, splitByRow=1)
    t.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), header_bg),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.HexColor("#374151")),
                ("ALIGN", (0, 0), (0, -1), "LEFT"),
                ("ALIGN", (1, 0), (1, -1), "RIGHT"),
                ("ALIGN", (2, 0), (2, -1), "CENTER"),
                ("ALIGN", (3, 0), (3, -1), "LEFT"),
                ("ALIGN", (4, 0), (4, -1), "LEFT"),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("FONTSIZE", (0, 0), (-1, -1), 8),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                ("LEFTPADDING", (0, 0), (-1, -1), 4),
                ("RIGHTPADDING", (0, 0), (-1, -1), 4),
                ("GRID", (0, 0), (-1, -1), 0.5, colors.HexColor("#e5e7eb")),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#fafafa")]),
            ]
        )
    )
    return t


def generate_pdf(workspace_id):
    """
    Generate expense report PDF for the given workspace.
    Returns PDF bytes.
    """
    from apps.workspaces.models import Workspace
    from apps.events.models import Event

    workspace = (
        Workspace.objects.filter(id=workspace_id)
        .select_related("logo")
        .first()
    )
    workspace_name = workspace.name if workspace else "Workspace"
    base_ccy = (workspace.currency or "USD").strip().upper() if workspace else "USD"
    if len(base_ccy) != 3:
        base_ccy = "USD"

    accent_hex = None
    if workspace and getattr(workspace, "accent_color", None):
        ac = (workspace.accent_color or "").strip()
        if _ACCENT_HEX.match(ac):
            accent_hex = ac

    buffer = BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=letter,
        rightMargin=0.75 * inch,
        leftMargin=0.75 * inch,
        topMargin=0.65 * inch,
        bottomMargin=0.65 * inch,
    )
    styles = getSampleStyleSheet()
    elements = []

    cell_style = ParagraphStyle(
        name="TableCell",
        parent=styles["Normal"],
        fontSize=8,
        leading=10,
    )
    amount_style = ParagraphStyle(
        name="TableAmount",
        parent=cell_style,
        alignment=TA_RIGHT,
    )

    header_style = ParagraphStyle(
        name="CompanyHeader",
        parent=styles["Normal"],
        fontSize=14,
        spaceAfter=2,
    )
    detail_style = ParagraphStyle(
        name="ReportDetail",
        parent=styles["Normal"],
        fontSize=9,
        textColor=colors.HexColor("#6b7280"),
        spaceAfter=2,
    )

    # Header: logo (left) + title block (right) — logo cell spans rows for alignment
    logo_img = _get_logo_image(workspace)
    now = datetime.now()
    generated_str = now.strftime("%B %d, %Y at %I:%M %p")

    title_block = Paragraph(f"<b>{escape(workspace_name)}</b>", header_style)
    subtitle = Paragraph("Expense Report", detail_style)
    meta = Paragraph(f"Generated: {generated_str}", detail_style)

    if logo_img:
        header_data = [
            [logo_img, title_block],
            ["", subtitle],
            ["", meta],
        ]
        header_table = Table(
            header_data,
            colWidths=[1.65 * inch, _INNER_WIDTH - 1.65 * inch],
        )
        header_table.setStyle(
            TableStyle(
                [
                    ("SPAN", (0, 0), (0, 2)),
                    ("VALIGN", (0, 0), (0, 0), "MIDDLE"),
                    ("VALIGN", (1, 0), (1, -1), "TOP"),
                    ("LEFTPADDING", (1, 0), (1, -1), 12),
                    ("RIGHTPADDING", (0, 0), (0, 2), 4),
                ]
            )
        )
        elements.append(header_table)
    else:
        elements.append(title_block)
        elements.append(subtitle)
        elements.append(meta)
    elements.append(Spacer(1, 0.3 * inch))

    # 1. Summary
    summary = get_workspace_expense_summary(workspace_id)
    elements.append(Paragraph("1. Summary", styles["Heading2"]))
    summary_data = [
        ["Metric", "Amount"],
        ["Total Budget", _fmt_currency(summary.get("total_budget", 0), base_ccy)],
        ["Total Spent", _fmt_currency(summary.get("total_spent", 0), base_ccy)],
        ["Remaining", _fmt_currency(summary.get("remaining_budget", 0), base_ccy)],
        ["Committed", _fmt_currency(summary.get("total_committed", 0), base_ccy)],
    ]
    if summary.get("total_revenue") is not None:
        summary_data.append(
            ["Revenue (from deals)", _fmt_currency(summary.get("total_revenue", 0), base_ccy)]
        )
    if summary.get("total_profit") is not None:
        summary_data.append(
            ["Profit / Gained", _fmt_currency(summary.get("total_profit", 0), base_ccy)]
        )
    elements.append(_build_metrics_table(summary_data, accent_hex=accent_hex))
    elements.append(Spacer(1, 0.22 * inch))

    # 2. By Event
    events = Event.objects.filter(workspace_id=workspace_id).order_by("name")
    elements.append(Paragraph("2. By Event", styles["Heading2"]))

    expenses_by_event = Expense.objects.filter(
        workspace_id=workspace_id,
        event__isnull=False,
        status=ExpenseStatus.APPROVED,
    ).select_related("event", "category").order_by("event__name", "-created_at")

    event_expenses = {}
    for exp in expenses_by_event:
        eid = str(exp.event_id) if exp.event_id else None
        if eid not in event_expenses:
            event_expenses[eid] = []
        event_expenses[eid].append(exp)

    hdr = ["Name", "Amount", "Date", "Category", "Status"]

    for event in events:
        roi = get_event_expense_summary(event.id, workspace_id)
        if roi is None:
            continue
        event_name = roi.get("event_name", event.name)
        total = roi.get("total_spend", 0)
        elements.append(
            Paragraph(
                f"<b>{escape(event_name)}</b> — Total: {escape(_fmt_currency(total, base_ccy))}",
                styles["Normal"],
            )
        )
        elements.append(Spacer(1, 0.08 * inch))

        exp_list = event_expenses.get(str(event.id), [])
        if exp_list:
            body_rows = []
            for exp in exp_list:
                date_str = ""
                if exp.spent_from:
                    date_str = exp.spent_from.strftime("%Y-%m-%d")
                elif exp.spent_to:
                    date_str = exp.spent_to.strftime("%Y-%m-%d")
                elif exp.created_at:
                    date_str = exp.created_at.strftime("%Y-%m-%d")
                cat_name = exp.category.name if exp.category else "—"
                nm = (exp.name or "")[:2000]
                body_rows.append(
                    (
                        nm,
                        _fmt_currency(exp.amount, base_ccy),
                        date_str,
                        cat_name[:2000] if cat_name else "—",
                        str(exp.status or "—"),
                    )
                )
            tbl = _build_expense_lines_table(
                hdr, body_rows, cell_style, amount_style, accent_hex=accent_hex
            )
            if tbl:
                elements.append(tbl)
        else:
            elements.append(Paragraph("No expenses", styles["Normal"]))
        elements.append(Spacer(1, 0.18 * inch))

    if not events.exists():
        elements.append(Paragraph("No events", styles["Normal"]))
    elements.append(Spacer(1, 0.2 * inch))

    # 3. By Category
    cat_totals = get_category_totals(workspace_id, event_id=None)
    categories = cat_totals.get("categories", [])
    elements.append(Paragraph("3. By Category", styles["Heading2"]))
    if categories:
        cat_data = [["Category", "Amount", "% of Total"]]
        for c in categories:
            cat_data.append(
                [
                    c.get("category_name", "—"),
                    _fmt_currency(c.get("amount", 0), base_ccy),
                    f"{c.get('percentage', 0):.1f}%",
                ]
            )
        elements.append(_build_category_table(cat_data, accent_hex=accent_hex))
    else:
        elements.append(Paragraph("No category data", styles["Normal"]))
    elements.append(Spacer(1, 0.2 * inch))

    # 4. General (No Event)
    no_event = get_expenses_without_event_summary(workspace_id)
    elements.append(Paragraph("4. General (No Event)", styles["Heading2"]))
    elements.append(
        Paragraph(
            f"Total: {escape(_fmt_currency(no_event.get('total_spend', 0), base_ccy))}",
            styles["Normal"],
        )
    )
    elements.append(Spacer(1, 0.08 * inch))

    no_event_expenses = Expense.objects.filter(
        workspace_id=workspace_id,
        event__isnull=True,
        status=ExpenseStatus.APPROVED,
    ).select_related("category").order_by("-created_at")

    if no_event_expenses:
        body_rows = []
        for exp in no_event_expenses:
            date_str = ""
            if exp.spent_from:
                date_str = exp.spent_from.strftime("%Y-%m-%d")
            elif exp.spent_to:
                date_str = exp.spent_to.strftime("%Y-%m-%d")
            elif exp.created_at:
                date_str = exp.created_at.strftime("%Y-%m-%d")
            cat_name = exp.category.name if exp.category else "—"
            nm = (exp.name or "")[:2000]
            body_rows.append(
                (
                    nm,
                    _fmt_currency(exp.amount, base_ccy),
                    date_str,
                    cat_name[:2000] if cat_name else "—",
                    str(exp.status or "—"),
                )
            )
        tbl = _build_expense_lines_table(
            hdr, body_rows, cell_style, amount_style, accent_hex=accent_hex
        )
        if tbl:
            elements.append(tbl)
    else:
        elements.append(Paragraph("No expenses", styles["Normal"]))

    doc.build(elements)
    return buffer.getvalue()
