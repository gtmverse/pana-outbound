from rest_framework import serializers
from apps.whatsapp.models.campaign import WhatsAppCampaign, WhatsAppCampaignStep

class WhatsAppCampaignStepSerializer(serializers.ModelSerializer):
    def validate_body_variables(self, value):
        if not isinstance(value, list) or not all(isinstance(v, str) for v in value):
            raise serializers.ValidationError('Must be a list of strings.')
        return value

    validate_header_variables = validate_body_variables

    class Meta:
        model = WhatsAppCampaignStep
        fields = [
            'id', 'step_order', 'template_name', 'language_code',
            'body_variables', 'header_variables',
            'delay_days', 'delay_hours', 'delay_minutes', 'is_enabled',
        ]
        extra_kwargs = {'step_order': {'required': False}}

class WhatsAppCampaignSerializer(serializers.ModelSerializer):
    steps = WhatsAppCampaignStepSerializer(many=True, read_only=True)

    class Meta:
        model = WhatsAppCampaign
        fields = [
            'id', 'workspace', 'name', 'description', 'status', 'trigger_type',
            'trigger_conditions', 'audience_filter',
            'send_window_start', 'send_window_end',
            'send_weekdays', 'timezone', 'steps', 'created_at', 'updated_at'
        ]
        read_only_fields = ['workspace']

