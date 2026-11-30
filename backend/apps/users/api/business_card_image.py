from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.decorators import api_view, permission_classes

@api_view(["GET"])
@permission_classes([IsAuthenticated])
def business_cards_image_list_view(request, workspace_id):
    from apps.workspaces.models import WorkspaceMembership
    from apps.users.models import BusinessCardImage

    membership = WorkspaceMembership.objects.filter(
        workspace_id=workspace_id,
        user=request.user,
        is_active=True
    ).first()

    if not membership:
        return Response({"detail": "Access denied."}, status=403)

    images = BusinessCardImage.objects.filter(
        workspace_id=workspace_id
    ).select_related("business_card", "user")

    data = [
        {
            "id": str(img.id),
            "card_id": str(img.business_card_id),
            "user_id": str(img.user_id),
            "image_url": img.image_url,
            "created_at": img.created_at.isoformat(),
            "updated_at": img.updated_at.isoformat(),
        }
        for img in images
    ]

    return Response(data)