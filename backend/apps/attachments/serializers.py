from rest_framework import serializers
from .models import Attachment
import os
import logging

logger = logging.getLogger(__name__)


class AttachmentSerializer(serializers.ModelSerializer):
    # Returns the permanent public S3 URL
    url = serializers.SerializerMethodField()
    created_by_name = serializers.SerializerMethodField()

    # Make extension_type optional since model auto-generates it
    extension_type = serializers.CharField(required=False, allow_blank=True, allow_null=True)

    class Meta:
        model = Attachment
        fields = [
            'id',
            'module',
            'module_id',
            'content',
            'mime_type',
            'type',
            'extension_type',
            'file_name',
            'file_size',
            'preview_url',
            's3_key',
            'asset_group',
            'lead_asset_group',
            'created_by',
            'created_by_name',
            'created_at',
            'updated_at',
            'url',
        ]
        read_only_fields = ['id', 'created_at', 'updated_at', 'url', 'created_by_name']

    def get_url(self, obj):
        """
        Returns the permanent public S3 URL for the attachment.
        The S3 bucket must allow public read access (s3:GetObject) for this to work.
        """
        if not obj.s3_key:
            return None

        bucket_name = os.getenv('AWS_S3_BUCKET_NAME')
        region = os.getenv('AWS_REGION', 'us-east-1')

        if not bucket_name:
            logger.warning("AWS_S3_BUCKET_NAME not configured, cannot build public URL")
            return None

        return f"https://{bucket_name}.s3.{region}.amazonaws.com/{obj.s3_key}"

    def get_created_by_name(self, obj):
        """Return the name of the user who created this attachment"""
        if obj.created_by:
            return getattr(obj.created_by, 'name', None) or getattr(obj.created_by, 'username', 'Unknown')
        return "Unknown"

    def validate_s3_key(self, value):
        """Ensure s3_key is not empty if provided"""
        if value:
            value = value.strip()
            if not value:
                raise serializers.ValidationError("s3_key cannot be empty")
        return value

    def create(self, validated_data):
        instance = super().create(validated_data)
        return instance