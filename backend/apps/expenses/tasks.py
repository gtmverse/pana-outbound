"""
Celery tasks for the expenses app.
"""
import logging
from celery import shared_task
from .models import Invoice
from .services import TextractService

logger = logging.getLogger(__name__)

@shared_task(
    name="expenses.process_invoice_ocr",
    # Multi-page PDFs use async Textract which polls for up to 5 minutes.
    # Add 60 s buffer → 360 s hard limit.
    time_limit=360,
    soft_time_limit=300,
)
def process_invoice_ocr(invoice_id):
    """
    Background task to process an invoice using Textract OCR.
    Handles both single-page (sync) and multi-page PDF (async) documents.
    """
    try:
        invoice = Invoice.objects.get(id=invoice_id)
        service = TextractService()
        success = service.process_invoice(invoice)
        if success:
            logger.info(f"Successfully processed OCR for invoice {invoice_id}")
        else:
            logger.error(f"Failed to process OCR for invoice {invoice_id}")
    except Invoice.DoesNotExist:
        logger.error(f"Invoice {invoice_id} does not exist for OCR processing")
    except Exception as e:
        logger.exception(f"Unexpected error in process_invoice_ocr for invoice {invoice_id}: {str(e)}")
