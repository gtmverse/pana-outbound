from rest_framework import serializers
from apps.workspaces.models import Workspace

CALENDAR_PROVIDER_CHOICES = [
    ('google', 'Google'),
('microsoft', 'Microsoft'),
    ('outlook', 'Outlook'),
]


class OAuthConnectSerializer(serializers.Serializer):
    provider = serializers.ChoiceField(choices=CALENDAR_PROVIDER_CHOICES)
    workspace_id = serializers.UUIDField()
    auth_code = serializers.CharField(required=False)
    redirect_uri = serializers.URLField(required=False)

    def validate_workspace_id(self, value):
        try:
            workspace = Workspace.objects.get(id=value)
            self.context['workspace'] = workspace
        except Workspace.DoesNotExist:
            raise serializers.ValidationError('Workspace not found.')
        return value
