from django.shortcuts import get_object_or_404
from rest_framework import generics, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.platform.api.serializers import (
    PlatformAdminCreateSerializer,
    PlatformAdminUpdateSerializer,
    PlatformAdminUserSerializer,
    PlatformProvisionWorkspaceSerializer,
)
from apps.platform.services.workspace_provision import provision_workspace_for_customer
from apps.platform.models.platform_admin import PlatformAdmin, PlatformAdminRole
from apps.users.models import User
from common.platform_mixins import PlatformAdminMixin
from common.platform_permissions import platform_access_payload


class PlatformMeView(PlatformAdminMixin, APIView):
    def get(self, request):
        return Response(platform_access_payload(request.user))


class PlatformProvisionWorkspaceView(PlatformAdminMixin, APIView):
    """Create a customer workspace; optionally invite the customer as owner on accept."""

    platform_minimum_role = PlatformAdminRole.EDITOR

    def post(self, request):
        serializer = PlatformProvisionWorkspaceSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            result = provision_workspace_for_customer(
                platform_admin_user=request.user,
                workspace_name=serializer.validated_data["workspace_name"],
                owner_email=serializer.validated_data.get("owner_email") or None,
                plan_segment=serializer.validated_data.get("plan_segment"),
            )
        except ValueError as exc:
            return Response({"error": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        return Response(result, status=status.HTTP_201_CREATED)


class PlatformAdminListCreateView(PlatformAdminMixin, generics.ListCreateAPIView):
    platform_minimum_role = PlatformAdminRole.ADMIN
    serializer_class = PlatformAdminUserSerializer

    def get_queryset(self):
        return PlatformAdmin.objects.select_related("user", "granted_by").order_by(
            "-granted_at"
        )

    def create(self, request, *args, **kwargs):
        serializer = PlatformAdminCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        email = serializer.validated_data["email"]
        role = serializer.validated_data["role"]
        user = User.objects.get(email__iexact=email)

        record, created = PlatformAdmin.objects.get_or_create(
            user=user,
            defaults={
                "role": role,
                "granted_by": request.user,
                "is_active": True,
            },
        )
        if not created:
            record.role = role
            record.is_active = True
            record.granted_by = request.user
            record.save()

        return Response(
            PlatformAdminUserSerializer(record).data,
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )


class PlatformAdminDetailView(PlatformAdminMixin, generics.RetrieveUpdateDestroyAPIView):
    platform_minimum_role = PlatformAdminRole.ADMIN
    serializer_class = PlatformAdminUserSerializer
    queryset = PlatformAdmin.objects.select_related("user", "granted_by")

    def get_serializer_class(self):
        if self.request.method in ("PUT", "PATCH"):
            return PlatformAdminUpdateSerializer
        return PlatformAdminUserSerializer

    def update(self, request, *args, **kwargs):
        partial = kwargs.pop("partial", False)
        instance = self.get_object()
        serializer = PlatformAdminUpdateSerializer(
            instance,
            data=request.data,
            partial=partial,
        )
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(PlatformAdminUserSerializer(instance).data)

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        if instance.user_id == request.user.id:
            return Response(
                {"error": "You cannot revoke your own platform access."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        instance.is_active = False
        instance.save(update_fields=["is_active", "updated_at"])
        return Response(status=status.HTTP_204_NO_CONTENT)
