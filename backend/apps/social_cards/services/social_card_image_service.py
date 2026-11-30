"""Generate social card images via OpenAI and upload to S3."""

from __future__ import annotations

import logging
import os
import uuid
from io import BytesIO
from urllib.request import urlopen

import boto3
from botocore.config import Config
from django.conf import settings

logger = logging.getLogger(__name__)

SIZE_MAP = {
    "1080x1080": "1024x1024",
    "1200x628": "1792x1024",
    "1080x1920": "1024x1792",
    "1920x1080": "1792x1024",
}


class SocialCardImageService:
    def __init__(self):
        self.s3_client = None
        self.bucket_name = os.getenv("AWS_S3_BUCKET_NAME", "mathiverse")
        self.region = os.getenv("AWS_REGION", "us-east-1")

    def _get_s3_client(self):
        if not self.s3_client:
            aws_access_key = os.getenv("AWS_ACCESS_KEY_ID")
            aws_secret_key = os.getenv("AWS_SECRET_ACCESS_KEY")
            if aws_access_key and aws_secret_key:
                self.s3_client = boto3.client(
                    "s3",
                    aws_access_key_id=aws_access_key,
                    aws_secret_access_key=aws_secret_key,
                    region_name=self.region,
                )
            else:
                self.s3_client = boto3.client(
                    "s3",
                    region_name=self.region,
                    config=Config(signature_version="s3v4"),
                )
        return self.s3_client

    def _openai_image_bytes(self, *, prompt: str, size: str = "1024x1024") -> bytes:
        api_key = (getattr(settings, "OPENAI_API_KEY", "") or "").strip()
        if not api_key:
            raise RuntimeError("OPENAI_API_KEY is not configured for image generation")

        from openai import OpenAI

        model = getattr(settings, "OPENAI_IMAGE_MODEL", "dall-e-3")
        client = OpenAI(api_key=api_key)
        openai_size = SIZE_MAP.get(size, size if size in SIZE_MAP.values() else "1024x1024")

        response = client.images.generate(
            model=model,
            prompt=prompt[:4000],
            size=openai_size,
            quality="standard",
            n=1,
        )
        item = response.data[0]
        if getattr(item, "b64_json", None):
            import base64

            return base64.b64decode(item.b64_json)
        if getattr(item, "url", None):
            with urlopen(item.url, timeout=120) as resp:
                return resp.read()
        raise RuntimeError("OpenAI image response had no url or b64_json")

    def upload_bytes(
        self,
        image_bytes: bytes,
        *,
        card_id: str,
        workspace_id: str,
        asset_id: str,
    ) -> str:
        key = f"mathiverse/{workspace_id}/attachments/social-card/{card_id}/{asset_id}.png"
        s3 = self._get_s3_client()
        s3.put_object(
            Bucket=self.bucket_name,
            Key=key,
            Body=image_bytes,
            ContentType="image/png",
        )
        return f"https://{self.bucket_name}.s3.{self.region}.amazonaws.com/{key}"

    def generate_and_upload(
        self,
        *,
        prompt: str,
        card_id: str,
        workspace_id: str,
        asset_id: str,
        size: str = "1024x1024",
    ) -> str:
        image_bytes = self._openai_image_bytes(prompt=prompt, size=size)
        return self.upload_bytes(
            image_bytes,
            card_id=card_id,
            workspace_id=workspace_id,
            asset_id=asset_id,
        )


social_card_image_service = SocialCardImageService()
