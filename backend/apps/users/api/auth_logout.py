from rest_framework.response import Response
from rest_framework import status
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework_simplejwt.tokens import RefreshToken
from drf_spectacular.utils import extend_schema

@extend_schema(
    summary="Logout User",
    description="Blacklist the refresh token (if rotation is enabled) and logout.",
    responses={200: {"description": "Logged out successfully"}},
    request=None
)
@api_view(['POST'])
@permission_classes([IsAuthenticated])
def logout_view(request):
    try:
        # In a stateless JWT setup, real server-side logout involves blacklisting the refresh token.
        # Ensure 'rest_framework_simplejwt.token_blacklist' is in INSTALLED_APPS
        refresh_token = request.data.get("refresh")
        
        if refresh_token:
            token = RefreshToken(refresh_token)
            token.blacklist()
            
        return Response({"message": "Logged out successfully."}, status=status.HTTP_200_OK)
    except Exception as e:
        # Even if blacklist fails (e.g. token invalid), we return 200 to the client to clear their side
        return Response({"message": "Logged out successfully."}, status=status.HTTP_200_OK)
