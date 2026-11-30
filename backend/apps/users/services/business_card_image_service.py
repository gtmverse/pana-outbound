# event-management/backend/apps/users/services/business_card_image_service.py
"""
Business Card Image Generation Service

This service generates business card images from templates and uploads them to S3.
"""

import os
import uuid
import boto3
import base64
import logging
from io import BytesIO
from django.conf import settings
from botocore.config import Config

logger = logging.getLogger(__name__)


class BusinessCardImageService:
    """Service for generating and managing business card images."""
    
    def __init__(self):
        self.s3_client = None
        self.bucket_name = os.getenv('AWS_S3_BUCKET_NAME', 'mathiverse')
        self.region = os.getenv('AWS_REGION', 'us-east-1')
        
    def _get_s3_client(self):
        """Initialize and return S3 client."""
        if not self.s3_client:
            aws_access_key = os.getenv('AWS_ACCESS_KEY_ID')
            aws_secret_key = os.getenv('AWS_SECRET_ACCESS_KEY')
            
            if aws_access_key and aws_secret_key:
                self.s3_client = boto3.client(
                    's3',
                    aws_access_key_id=aws_access_key,
                    aws_secret_access_key=aws_secret_key,
                    region_name=self.region
                )
            else:
                self.s3_client = boto3.client(
                    's3',
                    region_name=self.region,
                    config=Config(signature_version='s3v4')
                )
        return self.s3_client

    def get_presigned_image_url(self, image_url, expires_in=3600):
        """
        Return a presigned GET URL for an S3 image_url.
        Use this when the bucket blocks public access — presigned URLs work without bucket policy changes.

        Args:
            image_url: Full S3 URL (e.g. https://bucket.s3.region.amazonaws.com/key)
            expires_in: URL validity in seconds (default 1 hour)

        Returns:
            Presigned URL, or original image_url if it's not our S3 or generation fails.
        """
        if not image_url or ".amazonaws.com/" not in image_url:
            return image_url
        try:
            if ".s3." in image_url:
                key = image_url.split(".amazonaws.com/", 1)[-1].split("?")[0]
                bucket = image_url.split("https://")[-1].split(".s3.")[0]
            else:
                return image_url
            if not key or bucket != self.bucket_name:
                return image_url
            s3_client = self._get_s3_client()
            presigned = s3_client.generate_presigned_url(
                "get_object",
                Params={"Bucket": self.bucket_name, "Key": key},
                ExpiresIn=expires_in,
            )
            return presigned or image_url
        except Exception as e:
            logger.warning("Failed to generate presigned URL for %s: %s", image_url[:80], e)
            return image_url

    def generate_image_from_base64(self, base64_data, card_id, workspace_id=None):
        """
        Generate and upload business card image from base64 data.
        
        Args:
            base64_data (str): Base64 encoded image data
            card_id (str): Business card UUID
            workspace_id (str): Workspace UUID for S3 path (mathiverse/workspaceId/attachments/business-card/...)
            
        Returns:
            str: S3 URL of the uploaded image
        """
        try:
            # Remove data URL prefix if present
            if ',' in base64_data:
                base64_data = base64_data.split(',')[1]
            
            # Decode base64 to bytes
            image_bytes = base64.b64decode(base64_data)
            
            # Path: mathiverse/workspaceId/attachments/business-card/cardId/filename
            path_prefix = f"mathiverse/{workspace_id}/attachments/business-card/{card_id}" if workspace_id else f"business-cards/{card_id}"
            filename = f"{path_prefix}/{uuid.uuid4()}.png"
            
            # Upload to S3
            s3_client = self._get_s3_client()
            s3_client.put_object(
                Bucket=self.bucket_name,
                Key=filename,
                Body=image_bytes,
                ContentType='image/png',
                # Note: ACL removed - bucket policy should handle public access
                # If you need public access, configure bucket policy instead
            )
            
            # Generate S3 URL
            s3_url = f"https://{self.bucket_name}.s3.{self.region}.amazonaws.com/{filename}"
            
            return s3_url
            
        except Exception as e:
            raise Exception(f"Failed to upload business card image: {str(e)}")

    def generate_image_from_template(self, card_data, card_id, layout_id=None, colors=None, banner_image_url=None, app_domain=None, workspace_id=None):
        """
        Render business card from template data and upload to S3.

        Args:
            card_data: dict with full_name, designation, company_name, work_email, etc.
            card_id: Business card UUID (for S3 path and QR value)
            layout_id: template-13 .. template-18
            colors: dict with background, primary, secondary, tertiary
            banner_image_url: optional banner URL from template config
            app_domain: base URL for QR (e.g. https://app.com)
            workspace_id: Workspace UUID for S3 path (mathiverse/workspaceId/attachments/business-card/...)

        Returns:
            str: S3 URL of the uploaded image
        """
        from django.conf import settings
        from apps.qr.utils import get_public_share_base_url, origin_for_public_host

        # Prefer share-app origin for QR payloads so camera scanners get a real URL.
        if app_domain:
            app_domain = origin_for_public_host(app_domain)
        else:
            share_configured = bool(
                (getattr(settings, "SHARE_DOMAIN", None) or "").strip()
                or (getattr(settings, "PUBLIC_BASE_DOMAIN", None) or "").strip()
            )
            if share_configured:
                app_domain = get_public_share_base_url()
            if not app_domain:
                app_domain = origin_for_public_host(
                    getattr(settings, "APP_DOMAIN", None) or "http://localhost:3000"
                )
        qr_value = f"{app_domain.rstrip('/')}/bc/{card_id}"
        layout_id = layout_id or 'template-13'

        # Private S3 objects return 403 to Playwright/Pillow unless we use presigned GET URLs.
        card_data = dict(card_data or {})
        for _key in ("avatar_url", "company_logo"):
            _u = card_data.get(_key)
            if _u:
                card_data[_key] = self.get_presigned_image_url(_u)
        if banner_image_url:
            banner_image_url = self.get_presigned_image_url(banner_image_url)

        try:
            from .business_card_playwright_renderer import render_business_card_playwright
            png_bytes = render_business_card_playwright(
                card_data=card_data,
                qr_value=qr_value,
                layout_id=layout_id,
                colors=colors,
                banner_image_url=banner_image_url,
                scale=2,
            )
        except Exception as e:
            import logging
            logging.getLogger(__name__).warning(
                "Playwright render failed (%s), falling back to Pillow", str(e)
            )
            from .business_card_renderer import render_business_card
            png_bytes = render_business_card(
                card_data=card_data,
                qr_value=qr_value,
                layout_id=layout_id,
                colors=colors,
                banner_image_url=banner_image_url,
                scale=2,
            )

        path_prefix = f"mathiverse/{workspace_id}/attachments/business-card/{card_id}" if workspace_id else f"business-cards/{card_id}"
        filename = f"{path_prefix}/{uuid.uuid4()}.png"
        s3_client = self._get_s3_client()
        s3_client.put_object(
            Bucket=self.bucket_name,
            Key=filename,
            Body=png_bytes,
            ContentType='image/png',
        )
        return f"https://{self.bucket_name}.s3.{self.region}.amazonaws.com/{filename}"

    def delete_image(self, image_url):
        """
        Delete business card image from S3.
        
        Args:
            image_url (str): S3 URL of the image to delete
        """
        if not image_url:
            return

        try:
            key = None
            bucket = self.bucket_name
            if ".amazonaws.com/" in image_url:
                key = image_url.split(".amazonaws.com/", 1)[-1].split("?")[0]
                if "s3." in image_url:
                    bucket_from_url = image_url.split("https://")[-1].split(".s3.")[0]
                    if bucket_from_url:
                        bucket = bucket_from_url

            if key and bucket:
                s3_client = self._get_s3_client()
                s3_client.delete_object(Bucket=bucket, Key=key)
                logger.info(f"Deleted S3 object: {bucket}/{key}")
        except Exception as e:
            logger.warning(f"Failed to delete business card image from S3: {e}")
    
    def delete_all_card_images(self, card_id, workspace_id=None, image_url=None):
        """
        Delete all images for a specific business card.
        Tries both new path (mathiverse/workspaceId/attachments/business-card/...) and legacy path (business-cards/...).
        Also deletes the specific image_url if provided (catches path mismatches).
        
        Args:
            card_id (str): Business card UUID
            workspace_id (str): Workspace UUID for S3 path (mathiverse/workspaceId/attachments/business-card/...)
            image_url (str): Optional S3 URL of the card image (deleted directly as fallback)
        """
        bucket = os.getenv('AWS_S3_BUCKET_NAME') or self.bucket_name
        if not bucket:
            logger.warning("AWS_S3_BUCKET_NAME not configured, cannot delete business card images")
            return

        # Delete known image by URL first (handles path variations)
        if image_url:
            self.delete_image(image_url)

        prefixes = []
        if workspace_id:
            prefixes.append(f"mathiverse/{workspace_id}/attachments/business-card/{card_id}/")
        prefixes.append(f"business-cards/{card_id}/")  # Legacy path

        try:
            s3_client = self._get_s3_client()
            for prefix in prefixes:
                total_deleted = 0
                paginator = s3_client.get_paginator('list_objects_v2')
                for page in paginator.paginate(Bucket=bucket, Prefix=prefix):
                    contents = page.get('Contents', [])
                    if not contents:
                        continue
                    objects_to_delete = [{'Key': obj['Key']} for obj in contents]
                    resp = s3_client.delete_objects(
                        Bucket=bucket,
                        Delete={'Objects': objects_to_delete}
                    )
                    deleted = len(objects_to_delete)
                    total_deleted += deleted
                    if resp.get('Errors'):
                        for err in resp['Errors']:
                            logger.warning("S3 delete error for %s: %s", err.get('Key'), err.get('Message'))
                if total_deleted > 0:
                    logger.info("Deleted %d S3 objects for business card %s (prefix: %s)", total_deleted, card_id, prefix)
        except Exception as e:
            logger.exception("Failed to delete business card images from S3: %s", e)


# Singleton instance
business_card_image_service = BusinessCardImageService()
