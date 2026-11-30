from django.urls import path

from .budgets import budgets_report_view
from .demo_bookings import demo_bookings_report_view
from .events import events_report_view
from .expenses import expenses_report_view
from .export import module_report_pdf_export_view
from .leads import leads_report_view

urlpatterns = [
    path(
        "demo-bookings/",
        demo_bookings_report_view,
        name="reports-demo-bookings",
    ),
    path(
        "demo-bookings/export/pdf/",
        module_report_pdf_export_view,
        {"module": "demo-bookings"},
        name="reports-demo-bookings-export-pdf",
    ),
    path(
        "leads/",
        leads_report_view,
        name="reports-leads",
    ),
    path(
        "leads/export/pdf/",
        module_report_pdf_export_view,
        {"module": "leads"},
        name="reports-leads-export-pdf",
    ),
    path(
        "expenses/",
        expenses_report_view,
        name="reports-expenses",
    ),
    path(
        "expenses/export/pdf/",
        module_report_pdf_export_view,
        {"module": "expenses"},
        name="reports-expenses-export-pdf",
    ),
    path(
        "budgets/",
        budgets_report_view,
        name="reports-budgets",
    ),
    path(
        "budgets/export/pdf/",
        module_report_pdf_export_view,
        {"module": "budgets"},
        name="reports-budgets-export-pdf",
    ),
    path(
        "events/",
        events_report_view,
        name="reports-events",
    ),
    path(
        "events/export/pdf/",
        module_report_pdf_export_view,
        {"module": "events"},
        name="reports-events-export-pdf",
    ),
]
