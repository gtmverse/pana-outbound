from django.db import models
import uuid
import os
import mimetypes
from django.conf import settings
from django.db.models.signals import post_delete
from django.dispatch import receiver
import boto3
from botocore.config import Config
from botocore.exceptions import ClientError
import logging

logger = logging.getLogger(__name__)


def get_s3_client():
    """
    Returns an S3 client using IAM Role (no static credentials).
    On EC2, boto3 automatically picks up the attached IAM Role.
    """
    return boto3.client(
        's3',
        region_name=os.getenv('AWS_REGION', 'us-east-1'),
        config=Config(signature_version='s3v4')
    )


class Attachment(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)

    workspace = models.ForeignKey(
        'workspaces.Workspace',
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='attachments',
        db_index=True,
    )

    # Generic linkage
    module = models.CharField(max_length=100, db_index=True, help_text="The feature name, e.g., 'event', 'profile'")
    module_id = models.CharField(max_length=100, db_index=True, help_text="The ID of the record in the module")

    # Storing content in the database
    content = models.BinaryField(null=True, blank=True)
    mime_type = models.CharField(max_length=100, null=True, blank=True)

    # Metadata
    type = models.CharField(max_length=50, help_text="Broad category: 'image', 'document', 'sheet'")
    extension_type = models.CharField(max_length=20, help_text="Specific extension: 'jpg', 'pdf', 'xlsx'")
    file_name = models.CharField(max_length=255)
    file_size = models.IntegerField(help_text="Size in bytes", null=True, blank=True)
    preview_url = models.URLField(max_length=1000, null=True, blank=True)

    # S3 Storage
    s3_key = models.CharField(max_length=1000, null=True, blank=True)

    # Relationship to Asset Group (Folders)
    asset_group = models.ForeignKey(
        'events.EventAssetGroup',
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='attachments'
    )
    lead_asset_group = models.ForeignKey(
        'leads.LeadAssetGroup',
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='attachments',
    )

    # Author Information
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name='uploaded_attachments'
    )

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['module', 'module_id']),
            models.Index(fields=['type']),
        ]

    def save(self, *args, **kwargs):
        # Sanitize inputs to prevent issues
        if self.module:
            self.module = self.module.replace('"', '').replace("'", "").strip()
        if self.module_id:
            self.module_id = self.module_id.replace('"', '').replace("'", "").strip()

        # Auto-populate size if content is present
        if self.content and not self.file_size:
            self.file_size = len(self.content)

        # Derive metadata from file_name if available
        if self.file_name:
            if not self.extension_type:
                _, ext = os.path.splitext(self.file_name)
                self.extension_type = ext.lower().replace('.', '')

            if not self.mime_type:
                self.mime_type, _ = mimetypes.guess_type(self.file_name)

        # Derive broad category type if missing
        if not self.type:
            img_exts = ['jpg', 'jpeg', 'png', 'gif', 'svg', 'webp', 'jfif']
            doc_exts = ['pdf', 'doc', 'docx', 'txt']
            sheet_exts = ['xls', 'xlsx', 'csv']

            ext = self.extension_type if self.extension_type else ''

            if ext in img_exts:
                self.type = 'image'
            elif ext in doc_exts:
                self.type = 'document'
            elif ext in sheet_exts:
                self.type = 'sheet'
            else:
                self.type = 'other'

        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.file_name} ({self.module})"


@receiver(post_delete, sender=Attachment)
def delete_s3_file_on_attachment_delete(sender, instance, **kwargs):
    """
    Deletes the corresponding file from S3 when an Attachment object is deleted.
    Uses IAM Role — no static AWS credentials needed.
    """
    if not instance.s3_key:
        logger.info(f"No S3 key found for attachment {instance.id}, skipping S3 deletion")
        return

    logger.info(f"Attachment delete signal triggered for ID: {instance.id}, Key: {instance.s3_key}")

    try:
        bucket_name = os.getenv('AWS_S3_BUCKET_NAME', 'mathiverse')

        if not bucket_name:
            logger.error("AWS_S3_BUCKET_NAME not configured")
            return

        # ✅ Uses IAM Role — no static credentials
        s3 = get_s3_client()

        logger.info(f"Attempting to delete S3 object. Bucket: {bucket_name}, Key: {instance.s3_key}")

        # Check if object exists before deleting
        try:
            s3.head_object(Bucket=bucket_name, Key=instance.s3_key)
            logger.info(f"Object exists in S3, proceeding with deletion")
        except ClientError as e:
            if e.response['Error']['Code'] == '404':
                logger.warning(f"Object not found in S3: {instance.s3_key}")
                return
            else:
                raise

        # Delete the object
        response = s3.delete_object(Bucket=bucket_name, Key=instance.s3_key)
        status_code = response.get('ResponseMetadata', {}).get('HTTPStatusCode')
        logger.info(f"Successfully deleted S3 object: {instance.s3_key} (status: {status_code})")

    except ClientError as e:
        error_code = e.response['Error']['Code']
        error_message = e.response['Error']['Message']
        logger.error(f"AWS ClientError deleting S3 object: {error_code} - {error_message}")
    except Exception as e:
        logger.error(f"Unexpected error deleting S3 object: {str(e)}", exc_info=True)