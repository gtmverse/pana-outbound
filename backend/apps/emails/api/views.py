from rest_framework import viewsets, status
from rest_framework.decorators import action
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from django.shortcuts import get_object_or_404

from apps.emails.models import EmailTemplate, EmailTrigger
from apps.workspaces.models import Workspace, WorkspaceMembership
from common.mixins import EventContentPermissionMixin, WorkspaceAdminWriteMixin
from .serializers import (
    EmailTemplateSerializer,
    EmailTemplateCreateSerializer,
    EmailTriggerSerializer,
)


class EmailTemplateViewSet(EventContentPermissionMixin, WorkspaceAdminWriteMixin, viewsets.ModelViewSet):
    """ViewSet for managing email templates."""
    permission_classes = [IsAuthenticated]
    
    def get_serializer_class(self):
        if self.action in ['create', 'update', 'partial_update']:
            return EmailTemplateCreateSerializer
        return EmailTemplateSerializer

    def get_serializer_context(self):
        context = super().get_serializer_context()
        workspace_id = self.kwargs.get("workspace_id")
        if workspace_id:
            context["workspace"] = get_object_or_404(Workspace, id=workspace_id)
        return context
    
    def get_queryset(self):
        workspace_id = self.kwargs.get('workspace_id')
        queryset = EmailTemplate.objects.filter(
            workspace_id=workspace_id
        ).select_related('created_by').prefetch_related('triggers')
        
        # Filter by category if provided
        category = self.request.query_params.get('category')
        if category:
            queryset = queryset.filter(category=category)
        
        # Filter by active status if provided
        is_active = self.request.query_params.get('is_active')
        if is_active is not None:
            queryset = queryset.filter(is_active=is_active.lower() == 'true')
        
        return queryset.order_by('-created_at')
    
    def get_workspace(self):
        workspace_id = self.kwargs.get('workspace_id')
        return get_object_or_404(Workspace, id=workspace_id)
    
    def check_workspace_access(self):
        """Check if user has access to the workspace."""
        workspace = self.get_workspace()
        if not WorkspaceMembership.objects.filter(
            workspace=workspace,
            user=self.request.user,
            is_active=True
        ).exists():
            return False
        return True
    
    def list(self, request, *args, **kwargs):
        if not self.check_workspace_access():
            return Response(
                {'error': 'You do not have access to this workspace'},
                status=status.HTTP_403_FORBIDDEN
            )
        return super().list(request, *args, **kwargs)
    
    def retrieve(self, request, *args, **kwargs):
        if not self.check_workspace_access():
            return Response(
                {'error': 'You do not have access to this workspace'},
                status=status.HTTP_403_FORBIDDEN
            )
        return super().retrieve(request, *args, **kwargs)
    
    def perform_create(self, serializer):
        workspace = self.get_workspace()
        # Set available variables based on category
        category = serializer.validated_data.get('category', 'general')
        variables = EmailTemplate.get_variables_for_category(category)
        
        serializer.save(
            workspace=workspace,
            created_by=self.request.user,
            variables=variables
        )
    
    def create(self, request, *args, **kwargs):
        if not self.check_workspace_access():
            return Response(
                {'error': 'You do not have access to this workspace'},
                status=status.HTTP_403_FORBIDDEN
            )
        from apps.billing.entitlements import PlanGateError, assert_feature

        try:
            # Product restriction: Free has no email templates, independent of
            # PLAN_ENFORCEMENT_MODE (same pattern as digital-card caps).
            assert_feature(
                self.get_workspace(),
                'email_templates',
                always_enforce=True,
            )
        except PlanGateError as exc:
            return Response(exc.to_dict(), status=status.HTTP_403_FORBIDDEN)
        return super().create(request, *args, **kwargs)
    
    def update(self, request, *args, **kwargs):
        if not self.check_workspace_access():
            return Response(
                {'error': 'You do not have access to this workspace'},
                status=status.HTTP_403_FORBIDDEN
            )
        
        return super().update(request, *args, **kwargs)
    
    def destroy(self, request, *args, **kwargs):
        if not self.check_workspace_access():
            return Response(
                {'error': 'You do not have access to this workspace'},
                status=status.HTTP_403_FORBIDDEN
            )
        
        instance = self.get_object()
        
        # Don't allow deleting default templates
        if instance.is_default:
            return Response(
                {'error': 'Cannot delete default templates'},
                status=status.HTTP_403_FORBIDDEN
            )
        
        return super().destroy(request, *args, **kwargs)
    
    @action(detail=False, methods=['get'])
    def variables(self, request, workspace_id=None):
        """Get available variables for each category."""
        if not self.check_workspace_access():
            return Response(
                {'error': 'You do not have access to this workspace'},
                status=status.HTTP_403_FORBIDDEN
            )
        
        category = request.query_params.get('category')
        
        if category:
            variables = EmailTemplate.get_variables_for_category(category)
            return Response({
                'category': category,
                'variables': variables
            })
        
        # Return all variables by category
        all_variables = {}
        for cat_code, cat_name in EmailTemplate.CATEGORY_CHOICES:
            all_variables[cat_code] = {
                'name': cat_name,
                'variables': EmailTemplate.get_variables_for_category(cat_code)
            }
        
        return Response(all_variables)
    
    @action(detail=False, methods=['get'])
    def triggers(self, request, workspace_id=None):
        """Get available trigger types for each category."""
        if not self.check_workspace_access():
            return Response(
                {'error': 'You do not have access to this workspace'},
                status=status.HTTP_403_FORBIDDEN
            )
        
        category = request.query_params.get('category')
        
        if category:
            triggers = EmailTrigger.get_triggers_for_category(category)
            return Response({
                'category': category,
                'triggers': triggers
            })
        
        # Return all triggers by category
        all_triggers = {}
        for cat_code, cat_name in EmailTemplate.CATEGORY_CHOICES:
            all_triggers[cat_code] = {
                'name': cat_name,
                'triggers': EmailTrigger.get_triggers_for_category(cat_code)
            }
        
        return Response(all_triggers)
    
    @action(detail=False, methods=['get'], url_path='default-content')
    def default_content(self, request, workspace_id=None):
        """Get default subject and body content for a trigger type."""
        if not self.check_workspace_access():
            return Response(
                {'error': 'You do not have access to this workspace'},
                status=status.HTTP_403_FORBIDDEN
            )
        
        trigger_type = request.query_params.get('trigger_type')
        if not trigger_type:
            return Response(
                {'error': 'trigger_type parameter is required'},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        default_content = EmailTrigger.get_default_content(trigger_type)
        return Response(default_content)
    
    @action(detail=True, methods=['post'])
    def test(self, request, workspace_id=None, pk=None):
        """Send a test email using this template."""
        if not self.check_workspace_access():
            return Response(
                {'error': 'You do not have access to this workspace'},
                status=status.HTTP_403_FORBIDDEN
            )
        
        template = self.get_object()
        to_email = request.data.get('to_email', request.user.email)
        workspace = self.get_workspace()

        from apps.emails.services.platform_template_email import send_workspace_template_email
        from apps.emails.services.sample_context import build_email_template_test_context

        sample_context, trigger_type = build_email_template_test_context(
            template,
            workspace,
            request.user,
            to_email,
        )
        result = send_workspace_template_email(
            template=template,
            to_email=to_email,
            context=sample_context,
            trigger_type=trigger_type,
        )
        
        if result.get('id'):
            return Response({
                'message': f'Test email sent to {to_email}',
                'template': template.name,
                'email_id': result.get('id'),
            })
        else:
            return Response({
                'error': result.get('error', 'Failed to send test email'),
                'template': template.name,
            }, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

    @action(detail=False, methods=['get'])
    def workspace_members(self, request, workspace_id=None):
        """
        Get active workspace members for recipient selection.
        """

        if not self.check_workspace_access():
            return Response(
                {'error': 'You do not have access to this workspace'},
                status=status.HTTP_403_FORBIDDEN
            )

        members = WorkspaceMembership.objects.filter(
            workspace_id=workspace_id,
            is_active=True,
        ).select_related('user')

        data = []

        for member in members:
            if member.user:
                data.append({
                    "id": str(member.user.id),
                    "name": member.user.name,
                    "email": member.user.email,
                    "role": member.role,
                })

        return Response(data)
