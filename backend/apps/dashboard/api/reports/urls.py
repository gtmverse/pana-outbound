from django.urls import path

from .demo_bookings import demo_bookings_report_view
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
]
