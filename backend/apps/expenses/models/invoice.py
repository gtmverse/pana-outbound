"""
Invoice model for scanned documents with OCR data.
"""

import uuid
import os
import logging
import boto3
from botocore.config import Config
from botocore.exceptions import ClientError
from django.db import models
from django.conf import settings
from django.db.models.signals import post_delete
from django.dispatch import receiver

logger = logging.getLogger(__name__)


class Invoice(models.Model):
    """Scanned invoice document with OCR extracted data."""
    
    FILE_TYPE_CHOICES = [
        ('pdf', 'PDF'),
        ('image', 'Image'),
    ]
    
    OCR_STATUS_CHOICES = [
        ('pending', 'Pending'),
        ('processing', 'Processing'),
        ('completed', 'Completed'),
        ('failed', 'Failed'),
    ]
    
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(
        'workspaces.Workspace',
        on_delete=models.CASCADE,
        related_name='invoices'
    )
    expense = models.ForeignKey(
        'expenses.Expense',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='invoices',
        help_text='Expense this invoice is attached to',
    )

    # Document storage
    file_url = models.CharField(
        max_length=500,
        help_text='S3 public URL of the uploaded invoice'
    )
    s3_key = models.CharField(
        max_length=500,
        blank=True,
        default='',
        help_text='S3 object key used for Textract processing'
    )
    file_type = models.CharField(
        max_length=10,
        choices=FILE_TYPE_CHOICES,
        help_text='Type of uploaded file'
    )
    file_size = models.IntegerField(help_text='File size in bytes')
    
    # OCR extracted data
    ocr_data = models.JSONField(
        default=dict,
        blank=True,
        help_text='Raw OCR response from Textract'
    )
    vendor_name = models.CharField(max_length=255, null=True, blank=True)
    invoice_number = models.CharField(max_length=100, null=True, blank=True)
    invoice_date = models.DateField(null=True, blank=True)
    total_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        null=True,
        blank=True
    )
    tax_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        null=True,
        blank=True
    )
    currency = models.CharField(max_length=3, null=True, blank=True)
    line_items = models.JSONField(
        default=list,
        blank=True,
        help_text='Extracted line items from invoice'
    )
    
    # Processing status
    ocr_status = models.CharField(
        max_length=20,
        choices=OCR_STATUS_CHOICES,
        default='pending',
        help_text='OCR processing status'
    )
    ocr_confidence = models.FloatField(
        null=True,
        blank=True,
        help_text='OCR confidence score (0-100)'
    )
    manually_reviewed = models.BooleanField(
        default=False,
        help_text='Whether the OCR data has been manually reviewed'
    )
    ocr_error = models.TextField(
        blank=True,
        help_text='Error message if OCR processing failed'
    )
    
    # Metadata
    uploaded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name='invoices_uploaded'
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    
    class Meta:
        db_table = 'invoices'
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['workspace', 'ocr_status']),
            models.Index(fields=['vendor_name']),
            models.Index(fields=['invoice_date']),
        ]
    
    def __str__(self):
        if self.invoice_number:
            return f"Invoice {self.invoice_number}"
        return f"Invoice {self.id}"


@receiver(post_delete, sender=Invoice)
def delete_invoice_s3_file(sender, instance, **kwargs):
    """Delete the S3 file and linked Attachment record when an Invoice is deleted."""
    # Delete the S3 object
    if instance.s3_key:
        try:
            bucket = os.getenv('AWS_S3_BUCKET_NAME', 'mathiverse')
            s3 = boto3.client(
                's3',
                region_name=os.getenv('AWS_REGION', 'us-east-1'),
                config=Config(signature_version='s3v4'),
            )
            s3.delete_object(Bucket=bucket, Key=instance.s3_key)
            logger.info(f"Deleted S3 object for invoice {instance.id}: {instance.s3_key}")
        except ClientError as e:
            logger.error(f"Failed to delete S3 object for invoice {instance.id}: {e}")
        except Exception as e:
            logger.error(f"Unexpected error deleting S3 for invoice {instance.id}: {e}", exc_info=True)

    # Delete the linked Attachment record (which also fires its own post_delete → S3 cleanup,
    # but the key is already gone so that's a no-op; the DB record is what matters).
    try:
        from apps.attachments.models import Attachment
        Attachment.objects.filter(
            module='expense_invoice',
            module_id=str(instance.id),
        ).delete()
        logger.info(f"Deleted attachment records for invoice {instance.id}")
    except Exception as e:
        logger.error(f"Failed to delete attachments for invoice {instance.id}: {e}", exc_info=True)
