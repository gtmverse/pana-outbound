from rest_framework import serializers
from apps.whatsapp.models.campaign import WhatsAppCampaign, WhatsAppCampaignStep

class WhatsAppCampaignStepSerializer(serializers.ModelSerializer):
    class Meta:
        model = WhatsAppCampaignStep
        # delay_anchor decides whether a delay counts from the previous message
        # or from the event's own start/end. Leaving it out meant the API
        # silently discarded it and every step behaved as previous_step.
        fields = ['id', 'step_order', 'template_type', 'wait_for_condition', 'delay_days', 'delay_hours', 'delay_minutes', 'delay_anchor', 'is_enabled']

class WhatsAppCampaignSerializer(serializers.ModelSerializer):
    steps = WhatsAppCampaignStepSerializer(many=True, read_only=True)

    class Meta:
        model = WhatsAppCampaign
        fields = [
            'id', 'workspace', 'event', 'name', 'description', 'status', 'trigger_type',
            'trigger_conditions', 'audience_filter',
            'send_window_start', 'send_window_end',
            # timezone was missing, so the window the builder shows was read in
            # UTC no matter what the client sent — a 9-5 window silently became
            # 2:30pm-10:30pm for an IST event.
            'send_weekdays', 'timezone', 'steps', 'created_at', 'updated_at'
        ]
        read_only_fields = ['workspace']

    def validate(self, attrs):
        # The rsvp_event_invitation template is APPROVED in the WABA (verified
        # against /{WABA_ID}/message_templates), so blanket-rejecting activation
        # of every rsvp_accepted campaign is no longer correct — it made the
        # whole RSVP flow unusable. Re-add a check here only if a template this
        # campaign actually uses goes back to pending.
        return attrs

