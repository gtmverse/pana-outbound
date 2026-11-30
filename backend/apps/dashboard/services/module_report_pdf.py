"""Generate PDF exports for module dashboard reports."""

from __future__ import annotations

from io import BytesIO
from xml.sax.saxutils import escape

from reportlab.graphics import renderPDF
from reportlab.graphics.charts.barcharts import HorizontalBarChart, VerticalBarChart
from reportlab.graphics.charts.piecharts import Pie
from reportlab.graphics.shapes import Drawing
from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import inch
from reportlab.platypus import Flowable, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

_INNER_WIDTH = 7.0 * inch

_CHART_COLORS = [
    "#8061FF",
    "#00C350",
    "#3B82F6",
    "#F97316",
    "#EF4444",
    "#14B8A6",
    "#8B5CF6",
    "#EC4899",
]

_KPI_LABELS = {
    "total": "Total",
    "completed": "Completed",
    "converted": "Converted",
    "conversion_rate_percent": "Conversion rate (%)",
    "no_show_count": "No-shows",
    "no_show_rate_percent": "No-show rate (%)",
    "qualified": "Qualified",
    "won": "Won",
    "win_rate_percent": "Win rate (%)",
    "total_attendees": "Total attendees",
    "new_attendees": "New attendees",
    "returning_attendees": "Returning attendees",
    "new_pct": "New (%)",
    "returning_pct": "Returning (%)",
    "total_count": "Total count",
    "total_spend": "Total spend",
    "approved_spend": "Approved spend",
    "pending_count": "Pending count",
    "budget_count": "Budget count",
    "total_budget": "Total budget",
    "total_spent": "Total spent",
    "total_remaining": "Remaining",
    "total_committed": "Committed",
    "utilization_percent": "Utilization (%)",
    "total_events": "Total events",
    "active_count": "Active events",
    "completed_count": "Completed events",
    "total_allocated_budget": "Total allocated budget",
    "total_leads": "Total leads",
    "total_demo_bookings": "Total demo bookings",
}

_BREAKDOWN_TITLES = {
    "by_status": "By status",
    "by_source": "By source",
    "by_audience": "By audience",
    "by_mode": "By mode",
    "by_category": "By category",
    "by_health": "By health",
    "by_event_type": "By event type",
}


def _p(text, style):
    return Paragraph(escape(str(text)), style)


def _humanize_key(key: str) -> str:
    return _KPI_LABELS.get(key) or key.replace("_", " ").title()


def _format_kpi_value(key: str, value, currency: str | None) -> str:
    if isinstance(value, str):
        return value
    if currency and any(
        token in key
        for token in ("spend", "budget", "remaining", "committed", "allocated")
    ):
        return f"{currency} {float(value):,.2f}"
    if key.endswith("_percent"):
        return f"{value}%"
    if isinstance(value, float) and not value.is_integer():
        return f"{value:,.2f}"
    return f"{int(value):,}" if isinstance(value, (int, float)) else str(value)


def _table(data, col_widths):
    if not data:
        return None
    table = Table(data, colWidths=col_widths, repeatRows=1)
    table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#f3f4f6")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.HexColor("#374151")),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 9),
                ("ALIGN", (1, 1), (-1, -1), "RIGHT"),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("GRID", (0, 0), (-1, -1), 0.25, colors.HexColor("#e5e7eb")),
                ("LEFTPADDING", (0, 0), (-1, -1), 6),
                ("RIGHTPADDING", (0, 0), (-1, -1), 6),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
            ]
        )
    )
    return table


def _truncate_label(label: str, max_len: int = 18) -> str:
    text = (label or "—").strip()
    if len(text) <= max_len:
        return text
    return text[: max_len - 1] + "…"


class _ScaledDrawing(Flowable):
    """Embed a Drawing as PDF vectors — avoids renderPM / rlPyCairo."""

    def __init__(self, drawing: Drawing, width: float, height: float):
        Flowable.__init__(self)
        self._drawing = drawing
        self._target_width = width
        self._target_height = height

    def wrap(self, availWidth, availHeight):
        return (self._target_width, self._target_height)

    def draw(self):
        dw = float(self._drawing.width or self._target_width)
        dh = float(self._drawing.height or self._target_height)
        if dw <= 0 or dh <= 0:
            return
        sx = self._target_width / dw
        sy = self._target_height / dh
        self.canv.saveState()
        self.canv.scale(sx, sy)
        renderPDF.draw(self._drawing, self.canv, 0, 0, showBoundary=False)
        self.canv.restoreState()


def _drawing_flowable(drawing: Drawing, width: float, height: float) -> Flowable:
    return _ScaledDrawing(drawing, width, height)


def _horizontal_bar_chart(items: list[dict], *, width_pt: float = 500, height_pt: float = 180):
    rows = items[:8]
    if not rows:
        return None

    labels = [_truncate_label(str(row.get("label") or row.get("key") or "—")) for row in rows]
    values = [float(row.get("count") or 0) for row in rows]
    if not any(values):
        return None

    drawing = Drawing(width_pt, height_pt)
    chart = HorizontalBarChart()
    chart.x = 90
    chart.y = 20
    chart.width = width_pt - 110
    chart.height = height_pt - 40
    chart.data = [values]
    chart.categoryAxis.categoryNames = labels
    chart.categoryAxis.labels.fontSize = 8
    chart.valueAxis.labels.fontSize = 8
    chart.bars.strokeWidth = 0
    chart.bars[0].fillColor = colors.HexColor(_CHART_COLORS[0])
    drawing.add(chart)
    return drawing


def _vertical_bar_chart(
    labels: list[str],
    values: list[float],
    *,
    width_pt: float = 500,
    height_pt: float = 180,
    bar_colors: list[str] | None = None,
):
    if not labels or not values or not any(values):
        return None

    drawing = Drawing(width_pt, height_pt)
    chart = VerticalBarChart()
    chart.x = 40
    chart.y = 30
    chart.width = width_pt - 70
    chart.height = height_pt - 55
    chart.data = [values]
    chart.categoryAxis.categoryNames = [_truncate_label(label, 10) for label in labels]
    chart.categoryAxis.labels.fontSize = 7
    chart.categoryAxis.labels.angle = 30
    chart.valueAxis.labels.fontSize = 8
    chart.bars.strokeWidth = 0
    for idx, _ in enumerate(values):
        color = (bar_colors or _CHART_COLORS)[idx % len(bar_colors or _CHART_COLORS)]
        chart.bars[(0, idx)].fillColor = colors.HexColor(color)
    drawing.add(chart)
    return drawing


def _pie_chart(items: list[dict], *, width_pt: float = 260, height_pt: float = 180):
    rows = items[:8]
    if not rows:
        return None

    values = [float(row.get("count") or 0) for row in rows]
    if not any(values):
        return None

    labels = [_truncate_label(str(row.get("label") or row.get("key") or "—"), 14) for row in rows]
    drawing = Drawing(width_pt, height_pt)
    pie = Pie()
    pie.x = 10
    pie.y = 10
    pie.width = width_pt - 20
    pie.height = height_pt - 20
    pie.data = values
    pie.labels = labels
    pie.sideLabels = True
    pie.slices.strokeWidth = 0.5
    pie.slices.strokeColor = colors.white
    for idx in range(len(values)):
        pie.slices[idx].fillColor = colors.HexColor(_CHART_COLORS[idx % len(_CHART_COLORS)])
    drawing.add(pie)
    return drawing


def _budget_vs_actual_chart(rows: list[dict], *, width_pt: float = 500, height_pt: float = 200):
    if not rows:
        return None

    labels = [_truncate_label(str(row.get("label") or "—"), 12) for row in rows[:8]]
    budget_values = [float(row.get("budget") or 0) for row in rows[:8]]
    spent_values = [float(row.get("spent") or 0) for row in rows[:8]]
    if not any(budget_values) and not any(spent_values):
        return None

    drawing = Drawing(width_pt, height_pt)
    chart = VerticalBarChart()
    chart.x = 40
    chart.y = 35
    chart.width = width_pt - 70
    chart.height = height_pt - 65
    chart.data = [budget_values, spent_values]
    chart.categoryAxis.categoryNames = labels
    chart.categoryAxis.labels.fontSize = 7
    chart.categoryAxis.labels.angle = 30
    chart.valueAxis.labels.fontSize = 8
    chart.groupSpacing = 12
    chart.barSpacing = 2
    chart.bars.strokeWidth = 0
    for idx in range(len(labels)):
        chart.bars[(0, idx)].fillColor = colors.HexColor("#6b7280")
        chart.bars[(1, idx)].fillColor = colors.HexColor(_CHART_COLORS[0])
    drawing.add(chart)
    return drawing


def generate_module_report_pdf(
    title: str,
    payload: dict,
    *,
    workspace_name: str | None = None,
) -> bytes:
    """Build a PDF summary from a module report payload dict."""
    buffer = BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=letter,
        leftMargin=0.75 * inch,
        rightMargin=0.75 * inch,
        topMargin=0.75 * inch,
        bottomMargin=0.75 * inch,
    )

    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "ReportTitle",
        parent=styles["Heading1"],
        fontSize=16,
        spaceAfter=6,
        textColor=colors.HexColor("#111827"),
    )
    section_style = ParagraphStyle(
        "SectionTitle",
        parent=styles["Heading2"],
        fontSize=11,
        spaceBefore=10,
        spaceAfter=6,
        textColor=colors.HexColor("#374151"),
    )
    meta_style = ParagraphStyle(
        "Meta",
        parent=styles["Normal"],
        fontSize=9,
        textColor=colors.HexColor("#6b7280"),
        spaceAfter=4,
    )

    story = []
    story.append(_p(title, title_style))
    if workspace_name:
        story.append(_p(workspace_name, meta_style))

    meta = payload.get("meta") or {}
    currency = meta.get("currency")
    if meta.get("start") and meta.get("end"):
        story.append(_p(f"Period: {meta['start']} to {meta['end']}", meta_style))

    filter_bits = [
        f"{_humanize_key(key)}: {value or 'all'}"
        for key, value in meta.items()
        if key not in ("start", "end", "currency")
    ]
    if filter_bits:
        story.append(_p("Filters — " + ", ".join(filter_bits), meta_style))

    story.append(Spacer(1, 8))
    story.append(_p("Key metrics", section_style))

    kpi_rows = [["Metric", "Value"]]
    for key, value in (payload.get("kpis") or {}).items():
        kpi_rows.append(
            [
                _humanize_key(key),
                _format_kpi_value(key, value, currency),
            ]
        )
    kpi_table = _table(kpi_rows, [4.25 * inch, 2.75 * inch])
    if kpi_table:
        story.append(kpi_table)

    breakdowns = payload.get("breakdowns") or {}
    breakdown_keys = list(breakdowns.keys())
    for index, section_key in enumerate(breakdown_keys):
        items = breakdowns.get(section_key) or []
        if not items:
            continue

        story.append(Spacer(1, 8))
        section_title = _BREAKDOWN_TITLES.get(section_key, _humanize_key(section_key))
        story.append(_p(section_title, section_style))

        use_pie = section_key in ("by_status", "by_health", "by_mode")
        if use_pie:
            pie = _pie_chart(items)
            if pie:
                story.append(_drawing_flowable(pie, 3.2 * inch, 2.2 * inch))
        else:
            bar = _horizontal_bar_chart(items)
            if bar:
                story.append(_drawing_flowable(bar, 6.5 * inch, 2.2 * inch))

        rows = [["Label", "Value"]]
        for item in items:
            rows.append([item.get("label") or item.get("key") or "—", item.get("count", 0)])
        breakdown_table = _table(rows, [4.75 * inch, 2.25 * inch])
        if breakdown_table:
            story.append(Spacer(1, 4))
            story.append(breakdown_table)

    budget_rows = payload.get("budget_vs_actual") or []
    if budget_rows:
        story.append(Spacer(1, 8))
        story.append(_p("Budget vs actual", section_style))
        budget_chart = _budget_vs_actual_chart(budget_rows)
        if budget_chart:
            story.append(_drawing_flowable(budget_chart, 6.5 * inch, 2.4 * inch))
        rows = [["Label", "Budget", "Spent"]]
        for row in budget_rows:
            rows.append(
                [
                    row.get("label") or "—",
                    _format_kpi_value("total_budget", row.get("budget", 0), currency),
                    _format_kpi_value("total_spent", row.get("spent", 0), currency),
                ]
            )
        budget_table = _table(rows, [3.5 * inch, 1.75 * inch, 1.75 * inch])
        if budget_table:
            story.append(Spacer(1, 4))
            story.append(budget_table)

    series = payload.get("series") or []
    if series:
        story.append(Spacer(1, 8))
        story.append(_p("Over time", section_style))
        labels = [
            str(point.get("label") or point.get("date") or "—") for point in series
        ]
        values = [float(point.get("count") or 0) for point in series]
        series_chart = _vertical_bar_chart(labels, values)
        if series_chart:
            story.append(_drawing_flowable(series_chart, 6.5 * inch, 2.4 * inch))
        rows = [["Period", "Value"]]
        for point in series:
            rows.append(
                [
                    point.get("label") or point.get("date") or "—",
                    point.get("count", 0),
                ]
            )
        series_table = _table(rows, [4.75 * inch, 2.25 * inch])
        if series_table:
            story.append(Spacer(1, 4))
            story.append(series_table)

    doc.build(story)
    return buffer.getvalue()
