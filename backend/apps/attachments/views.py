# from rest_framework import viewsets, status, parsers, permissions
# from rest_framework.response import Response
# from rest_framework.decorators import action
# from django_filters.rest_framework import DjangoFilterBackend
# from django.http import HttpResponse
# import boto3
# from botocore.config import Config
# import os
# import logging
# from .models import Attachment
# from .serializers import AttachmentSerializer

# logger = logging.getLogger(__name__)

# class AttachmentViewSet(viewsets.ModelViewSet):
#     permission_classes = [permissions.AllowAny]
#     serializer_class = AttachmentSerializer
#     parser_classes = [parsers.MultiPartParser, parsers.FormParser, parsers.JSONParser]
#     filter_backends = [DjangoFilterBackend]
#     filterset_fields = ['module', 'module_id', 'type', 'extension_type']

#     def get_queryset(self):
#         """
#         Queryset for attachments. 
#         Note: Attachment model currently doesn't have workspace_id, 
#         so we don't filter by it yet.
#         """
#         return Attachment.objects.all()

#     def create(self, request, *args, **kwargs):
#         workspace_id = self.kwargs.get('workspace_id')
#         # Use a mutable copy of request data
#         data = request.data.copy() if hasattr(request.data, 'copy') else request.data
        
#         module = data.get('module')
#         module_id = data.get('module_id')
#         group_id = data.get('asset_group', 'general')
#         file_obj = request.FILES.get('file')

#         if not module or not module_id:
#             return Response(
#                 {"error": "module and module_id are required fields."}, 
#                 status=status.HTTP_400_BAD_REQUEST
#             )

#         # Track uploader
#         if request.user.is_authenticated:
#             data['created_by'] = request.user.id

#         # Handle direct file upload to S3 if file is provided
#         if file_obj:
#             try:
#                 # Generate S3 key
#                 import uuid
#                 ext = os.path.splitext(file_obj.name)[1]
#                 unique_name = f"{uuid.uuid4()}{ext}"
#                 event_path = f"event/{module_id}" if module == 'event' else "workspace"
#                 s3_key = f"mathiverse/{workspace_id}/{event_path}/attachments/{group_id}/{unique_name}"

#                 # Upload to S3
#                 aws_access_key = os.getenv('AWS_ACCESS_KEY_ID')
#                 aws_secret_key = os.getenv('AWS_SECRET_ACCESS_KEY')
#                 aws_region = os.getenv('AWS_REGION', 'us-east-1')
#                 aws_bucket = os.getenv('AWS_S3_BUCKET_NAME')

#                 if all([aws_access_key, aws_secret_key, aws_bucket]):
#                     s3_client = boto3.client(
#                         's3',
#                         aws_access_key_id=aws_access_key,
#                         aws_secret_access_key=aws_secret_key,
#                         region_name=aws_region
#                     )
#                     s3_client.upload_fileobj(file_obj, aws_bucket, s3_key)
                    
#                     # Update data with generated metadata
#                     data['s3_key'] = s3_key
#                     data['file_name'] = file_obj.name
#                     data['file_size'] = file_obj.size
#                     data['mime_type'] = file_obj.content_type
#                     logger.info(f"Server-side upload successful: {s3_key}")
#             except Exception as e:
#                 logger.error(f"Server-side S3 upload failed: {str(e)}")
        
#         # Initialize serializer with the modified data
#         serializer = self.get_serializer(data=data)
#         serializer.is_valid(raise_exception=True)
#         self.perform_create(serializer)
#         headers = self.get_success_headers(serializer.data)
#         return Response(serializer.data, status=status.HTTP_201_CREATED, headers=headers)

#     def destroy(self, request, *args, **kwargs):
#         """Override destroy to add logging"""
#         instance = self.get_object()
#         logger.info(f"Deleting attachment {instance.id} with S3 key: {instance.s3_key}")
        
#         # The post_delete signal will handle S3 deletion
#         return super().destroy(request, *args, **kwargs)

#     @action(detail=False, methods=['post'], url_path='presigned-url')
#     def presigned_url(self, request, workspace_id=None):
#         file_name = request.data.get('fileName')
#         file_type = request.data.get('fileType')
#         workspace_id = request.data.get('workspaceId')
#         event_id = request.data.get('eventId')
#         group_id = request.data.get('groupId', 'general')

#         if not all([file_name, file_type, workspace_id]):
#             return Response(
#                 {"error": "fileName, fileType, and workspaceId are required."},
#                 status=status.HTTP_400_BAD_REQUEST
#             )
        
#         # Use eventId if provided, otherwise default to 'workspace'
#         event_path = f"event/{event_id}" if event_id else "workspace"
        
#         # Generate unique file name
#         import uuid
#         ext = os.path.splitext(file_name)[1]
#         unique_name = f"{uuid.uuid4()}{ext}"
        
#         # path structure updated to handle missing event_id
#         s3_key = f"mathiverse/{workspace_id}/{event_path}/attachments/{group_id}/{unique_name}"

#         # Access AWS credentials directly from environment variables
#         aws_access_key = os.getenv('AWS_ACCESS_KEY_ID')
#         aws_secret_key = os.getenv('AWS_SECRET_ACCESS_KEY')
#         aws_region = os.getenv('AWS_REGION', 'us-east-1')
#         aws_bucket = os.getenv('AWS_S3_BUCKET_NAME')

#         # Validate required AWS credentials
#         if not all([aws_access_key, aws_secret_key, aws_bucket]):
#             return Response(
#                 {"error": "AWS credentials are not properly configured in environment variables."},
#                 status=status.HTTP_500_INTERNAL_SERVER_ERROR
#             )

#         s3_client = boto3.client(
#             's3',
#             aws_access_key_id=aws_access_key,
#             aws_secret_access_key=aws_secret_key,
#             region_name=aws_region,
#             config=Config(signature_version='s3v4')
#         )

#         try:
#             response = s3_client.generate_presigned_url(
#                 'put_object',
#                 Params={
#                     'Bucket': aws_bucket,
#                     'Key': s3_key,
#                     # Removed ContentType to allow browser to handle it and avoid preflight issues
#                 },
#                 ExpiresIn=3600
#             )
            
#             logger.info(f"Generated presigned URL for S3 key: {s3_key}")
            
#             return Response({
#                 'url': response,
#                 's3Key': s3_key,
#                 'publicUrl': f"https://{aws_bucket}.s3.{aws_region}.amazonaws.com/{s3_key}"
#             })
#         except Exception as e:
#             logger.error(f"Error generating presigned URL: {str(e)}")
#             return Response({"error": str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

#     @action(detail=True, methods=['get'], url_path='download')
#     def download(self, request, pk=None, workspace_id=None):
#         """
#         Generate a presigned S3 URL for downloading an attachment
#         """
#         try:
#             attachment = self.get_object()

#             if not attachment.s3_key:
#                 return Response(
#                     {"error": "Attachment does not have an S3 key"},
#                     status=status.HTTP_400_BAD_REQUEST
#                 )

#             # Get AWS credentials
#             aws_access_key = os.getenv('AWS_ACCESS_KEY_ID')
#             aws_secret_key = os.getenv('AWS_SECRET_ACCESS_KEY')
#             aws_region = os.getenv('AWS_REGION', 'us-east-1')
#             aws_bucket = os.getenv('AWS_S3_BUCKET_NAME')

#             if not all([aws_access_key, aws_secret_key, aws_bucket]):
#                 return Response(
#                     {"error": "AWS credentials not configured"},
#                     status=status.HTTP_500_INTERNAL_SERVER_ERROR
#                 )

#             s3_client = boto3.client(
#                 's3',
#                 aws_access_key_id=aws_access_key,
#                 aws_secret_access_key=aws_secret_key,
#                 region_name=aws_region,
#                 config=Config(signature_version='s3v4')
#             )

#             # Generate presigned URL with download headers
#             signed_url = s3_client.generate_presigned_url(
#                 'get_object',
#                 Params={
#                     'Bucket': aws_bucket,
#                     'Key': attachment.s3_key,
#                     'ResponseContentDisposition': f'attachment; filename="{attachment.file_name}"',
#                     'ResponseContentType': attachment.mime_type or 'application/octet-stream',
#                 },
#                 ExpiresIn=3600  # 1 hour
#             )

#             logger.info(f"Generated download URL for attachment {attachment.id}")

#             return Response({
#                 'url': signed_url,
#                 'file_name': attachment.file_name,
#                 'mime_type': attachment.mime_type,
#                 'expires_in': 3600
#             })

#         except Exception as e:
#             logger.error(f"S3 download error: {str(e)}")
#             return Response(
#                 {"error": f"Failed to generate download URL: {str(e)}"},
#                 status=status.HTTP_500_INTERNAL_SERVER_ERROR
#             )
    
#     def list(self, request, *args, **kwargs):
#         return super().list(request, *args, **kwargs)



from rest_framework import viewsets, status, parsers, permissions
from rest_framework.response import Response
from rest_framework.decorators import action
from django_filters.rest_framework import DjangoFilterBackend
from common.mixins import WorkspaceModulePermissionMixin
from common.upload_validation import (
    ATTACHMENT_MAX_BYTES,
    attachment_mime_error_response,
    resolve_attachment_mime,
    validate_attachment_file_size,
)
import boto3
from botocore.config import Config
import os
import uuid
import logging
from .models import Attachment
from .serializers import AttachmentSerializer

logger = logging.getLogger(__name__)

# ✅ Create ONE shared S3 client using IAM Role (no credentials needed)
def get_s3_client():
    return boto3.client(
        's3',
        region_name=os.getenv('AWS_REGION', 'us-east-1'),
        config=Config(signature_version='s3v4')
    )

class AttachmentViewSet(WorkspaceModulePermissionMixin, viewsets.ModelViewSet):
    permission_scope_module = 'assets'
    permission_classes = [permissions.IsAuthenticated]
    serializer_class = AttachmentSerializer
    parser_classes = [parsers.MultiPartParser, parsers.FormParser, parsers.JSONParser]
    filter_backends = [DjangoFilterBackend]
    filterset_fields = ['module', 'module_id', 'type', 'extension_type', 'asset_group', 'lead_asset_group']

    def perform_create(self, serializer):
        serializer.save(workspace_id=self.kwargs.get('workspace_id'))

    def get_queryset(self):
        return Attachment.objects.filter(workspace_id=self.kwargs.get('workspace_id'))

    def create(self, request, *args, **kwargs):
        workspace_id = self.kwargs.get('workspace_id')
        data = request.data.copy() if hasattr(request.data, 'copy') else request.data

        module = data.get('module')
        module_id = data.get('module_id')
        group_id = data.get('asset_group') or data.get('lead_asset_group') or 'general'
        file_obj = request.FILES.get('file')

        if not module or not module_id:
            return Response(
                {"error": "module and module_id are required fields."},
                status=status.HTTP_400_BAD_REQUEST
            )

        if request.user.is_authenticated:
            data['created_by'] = request.user.id

        if file_obj:
            content_type = (getattr(file_obj, 'content_type', '') or '').lower()
            resolved_type, mime_err = resolve_attachment_mime(file_obj.name, content_type)
            if mime_err:
                return attachment_mime_error_response(mime_err)
            size_err = validate_attachment_file_size(file_obj.size)
            if size_err:
                return attachment_mime_error_response(size_err)
            try:
                ext = os.path.splitext(file_obj.name)[1]
                unique_name = f"{uuid.uuid4()}{ext}"
                if module == 'event':
                    storage_path = f"event/{module_id}"
                elif module == 'lead':
                    storage_path = f"lead/{module_id}"
                else:
                    storage_path = "workspace"
                s3_key = f"mathiverse/{workspace_id}/{storage_path}/attachments/{group_id}/{unique_name}"

                aws_bucket = os.getenv('AWS_S3_BUCKET_NAME')
                if not aws_bucket:
                    raise ValueError("AWS_S3_BUCKET_NAME not configured")

                # ✅ Uses IAM Role automatically
                s3_client = get_s3_client()
                s3_client.upload_fileobj(file_obj, aws_bucket, s3_key)

                data['s3_key'] = s3_key
                data['file_name'] = file_obj.name
                data['file_size'] = file_obj.size
                data['mime_type'] = resolved_type or file_obj.content_type
                logger.info(f"Server-side upload successful: {s3_key}")
            except Exception as e:
                logger.error(f"Server-side S3 upload failed: {str(e)}")

        serializer = self.get_serializer(data=data)
        serializer.is_valid(raise_exception=True)
        self.perform_create(serializer)
        headers = self.get_success_headers(serializer.data)
        return Response(serializer.data, status=status.HTTP_201_CREATED, headers=headers)

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        logger.info(f"Deleting attachment {instance.id} with S3 key: {instance.s3_key}")
        return super().destroy(request, *args, **kwargs)

    @action(detail=False, methods=['post'], url_path='presigned-url')
    def presigned_url(self, request, workspace_id=None):
        file_name = request.data.get('fileName')
        file_type = request.data.get('fileType')
        url_workspace_id = self.kwargs.get('workspace_id')
        body_workspace_id = request.data.get('workspaceId')
        if body_workspace_id and str(body_workspace_id) != str(url_workspace_id):
            return Response(
                {"error": "workspaceId does not match the request URL."},
                status=status.HTTP_403_FORBIDDEN,
            )
        workspace_id = url_workspace_id
        event_id = request.data.get('eventId')
        lead_id = request.data.get('leadId')
        group_id = request.data.get('groupId', 'general')

        if not all([file_name, file_type, workspace_id]):
            return Response(
                {"error": "fileName, fileType, and workspaceId are required."},
                status=status.HTTP_400_BAD_REQUEST
            )

        resolved_type, mime_err = resolve_attachment_mime(file_name, file_type)
        if mime_err:
            return attachment_mime_error_response(mime_err)

        aws_bucket = os.getenv('AWS_S3_BUCKET_NAME')
        aws_region = os.getenv('AWS_REGION', 'us-east-1')

        if not aws_bucket:
            return Response(
                {"error": "S3 bucket not configured."},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR
            )

        if event_id:
            storage_path = f"event/{event_id}"
        elif lead_id:
            storage_path = f"lead/{lead_id}"
        else:
            storage_path = "workspace"
        ext = os.path.splitext(file_name)[1]
        unique_name = f"{uuid.uuid4()}{ext}"
        s3_key = f"mathiverse/{workspace_id}/{storage_path}/attachments/{group_id}/{unique_name}"

        try:
            # ✅ Uses IAM Role - presigned URL will show ASIA... (temporary) not AKIA... (permanent)
            s3_client = get_s3_client()

            presigned_url = s3_client.generate_presigned_url(
                'put_object',
                Params={
                    'Bucket': aws_bucket,
                    'Key': s3_key,
                },
                ExpiresIn=3600  # 1 hour
            )

            logger.info(f"Generated presigned URL for S3 key: {s3_key}")

            return Response({
                'url': presigned_url,
                's3Key': s3_key,
                'publicUrl': f"https://{aws_bucket}.s3.{aws_region}.amazonaws.com/{s3_key}"
            })
        except Exception as e:
            logger.error(f"Error generating presigned URL: {str(e)}")
            return Response({"error": str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

    @action(detail=True, methods=['get'], url_path='download')
    def download(self, request, pk=None, workspace_id=None):
        try:
            attachment = self.get_object()

            if not attachment.s3_key:
                return Response(
                    {"error": "Attachment does not have an S3 key"},
                    status=status.HTTP_400_BAD_REQUEST
                )

            aws_bucket = os.getenv('AWS_S3_BUCKET_NAME')
            if not aws_bucket:
                return Response(
                    {"error": "S3 bucket not configured"},
                    status=status.HTTP_500_INTERNAL_SERVER_ERROR
                )

            # ✅ Uses IAM Role automatically
            s3_client = get_s3_client()

            signed_url = s3_client.generate_presigned_url(
                'get_object',
                Params={
                    'Bucket': aws_bucket,
                    'Key': attachment.s3_key,
                    'ResponseContentDisposition': f'attachment; filename="{attachment.file_name}"',
                    'ResponseContentType': attachment.mime_type or 'application/octet-stream',
                },
                ExpiresIn=3600  # 1 hour
            )

            logger.info(f"Generated download URL for attachment {attachment.id}")

            return Response({
                'url': signed_url,
                'file_name': attachment.file_name,
                'mime_type': attachment.mime_type,
                'expires_in': 3600
            })

        except Exception as e:
            logger.error(f"S3 download error: {str(e)}")
            return Response(
                {"error": f"Failed to generate download URL: {str(e)}"},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR
            )

    def list(self, request, *args, **kwargs):
        return super().list(request, *args, **kwargs)