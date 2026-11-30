"""Profile picture upload - presigned URL for S3 profile-picture folder."""
import os
import uuid
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
import boto3
from botocore.config import Config


def get_s3_client():
    return boto3.client(
        's3',
        region_name=os.getenv('AWS_REGION', 'us-east-1'),
        config=Config(signature_version='s3v4')
    )


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def profile_picture_presigned_url_view(request):
    """
    Generate presigned URL for uploading profile picture.
    S3 path: mathiverse/{workspace_id}/attachments/profile-picture/{user_id}/{filename}
    """
    file_name = request.data.get('fileName')
    file_type = request.data.get('fileType')
    workspace_id = request.data.get('workspaceId')
    for_user_id = request.data.get('forUserId')

    if not file_name or not file_type:
        return Response(
            {'error': 'fileName and fileType are required.'},
            status=status.HTTP_400_BAD_REQUEST
        )
    
    if not isinstance(file_name, str):
        return Response(
            {"error": "fileName must be a valid string."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    file_name = file_name.strip()

    if not file_name:
        return Response(
            {"error": "fileName cannot be empty."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    # Resolve workspace_id: from request or user's active workspace
    if not workspace_id:
        from apps.workspaces.models import WorkspaceMembership
        membership = WorkspaceMembership.objects.filter(
            user=request.user,
            is_active=True
        ).first()
        if membership:
            workspace_id = str(membership.workspace_id)
        else:
            return Response(
                {'error': 'workspaceId is required when user has no active workspace.'},
                status=status.HTTP_400_BAD_REQUEST
            )
    else:
        workspace_id = str(workspace_id)
        from apps.workspaces.models import WorkspaceMembership
        if not WorkspaceMembership.objects.filter(
            workspace_id=workspace_id,
            user=request.user,
            is_active=True,
        ).exists():
            return Response(
                {'error': 'You do not have access to this workspace.'},
                status=status.HTTP_403_FORBIDDEN,
            )

    user_id = str(request.user.id)
    if for_user_id:
        from apps.workspaces.models import WorkspaceMembership
        for_user_id = str(for_user_id)
        is_admin = WorkspaceMembership.objects.filter(
            workspace_id=workspace_id,
            user=request.user,
            is_active=True,
            role='admin',
        ).exists()
        if not is_admin:
            return Response(
                {'error': 'Only workspace administrators can upload on behalf of another member.'},
                status=status.HTTP_403_FORBIDDEN
            )
        target_ok = WorkspaceMembership.objects.filter(
            workspace_id=workspace_id,
            user_id=for_user_id,
            is_active=True,
            invite_token__isnull=True,
        ).exists()
        if not target_ok:
            return Response(
                {'error': 'Target user is not an active member of this workspace.'},
                status=status.HTTP_400_BAD_REQUEST
            )
        user_id = for_user_id

    # Validate image type
    allowed_types = ['image/jpeg', 'image/png', 'image/gif', 'image/webp']
    if file_type not in allowed_types:
        return Response(
            {'error': 'Invalid file type. Allowed: JPEG, PNG, GIF, WebP'},
            status=status.HTTP_400_BAD_REQUEST
        )

    aws_bucket = os.getenv('AWS_S3_BUCKET_NAME')
    aws_region = os.getenv('AWS_REGION', 'us-east-1')

    if not aws_bucket:
        return Response(
            {'error': 'S3 bucket not configured.'},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR
        )

    ext = os.path.splitext(file_name)[1].lower() or '.jpg'
    unique_name = f"{uuid.uuid4()}{ext}"
    # mathiverse/{workspace_id}/attachments/profile-picture/{user_id}/filename
    s3_key = f"mathiverse/{workspace_id}/attachments/profile-picture/{user_id}/{unique_name}"

    try:
        s3_client = get_s3_client()
        presigned_url = s3_client.generate_presigned_url(
            'put_object',
            Params={
                'Bucket': aws_bucket,
                'Key': s3_key,
            },
            ExpiresIn=3600
        )

        public_url = f"https://{aws_bucket}.s3.{aws_region}.amazonaws.com/{s3_key}"

        return Response({
            'url': presigned_url,
            's3Key': s3_key,
            'publicUrl': public_url,
        })
    except Exception as e:
        return Response({'error': str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
