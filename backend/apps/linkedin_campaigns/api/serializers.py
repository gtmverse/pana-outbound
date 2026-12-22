from django.utils import timezone
from rest_framework import serializers

from apps.linkedin_campaigns.models import (
    LinkedInConnection,
    LinkedInEnrollmentStatus,
    LinkedInSequence,
    LinkedInSequenceStep,
    LinkedInSequenceEnrollment,
    LinkedInSendLog,
    LinkedInUnsubscribe,
)

# Longest gap allowed between two actions on one LinkedIn account (24 hours).
MAX_ACTION_DELAY_MINUTES = 1440


class LinkedInConnectionSerializer(serializers.ModelSerializer):
    available_sending_capacity = serializers.SerializerMethodField()
    action_capacity = serializers.SerializerMethodField()
    daily_send_count = serializers.SerializerMethodField()
    message_daily_send_count = serializers.SerializerMethodField()
    inmail_daily_send_count = serializers.SerializerMethodField()
    connection_request_daily_send_count = serializers.SerializerMethodField()
    connection_request_note_daily_send_count = serializers.SerializerMethodField()
    daily_actions_used = serializers.SerializerMethodField()
    daily_actions_limit = serializers.SerializerMethodField()
    daily_actions_remaining = serializers.SerializerMethodField()
    profile_name = serializers.SerializerMethodField()
    profile_image_url = serializers.SerializerMethodField()
    profile_headline = serializers.SerializerMethodField()
    profile_location = serializers.SerializerMethodField()
    profile_email = serializers.SerializerMethodField()
    public_identifier = serializers.SerializerMethodField()
    profile_synced_at = serializers.SerializerMethodField()
    profile_sync_error = serializers.SerializerMethodField()

    class Meta:
        model = LinkedInConnection
        fields = [
            'id',
            'unipile_account_id',
            'label',
            'linkedin_profile_url',
            'linkedin_username',
            'linkedin_provider_id',
            'profile_name',
            'profile_image_url',
            'profile_headline',
            'profile_location',
            'profile_email',
            'public_identifier',
            'profile_synced_at',
            'profile_sync_error',
            'status',
            'is_default',
            'config',
            'daily_send_count',
            'daily_send_limit',
            'message_daily_limit',
            'message_daily_send_count',
            'inmail_daily_limit',
            'inmail_daily_send_count',
            'connection_request_daily_limit',
            'connection_request_daily_send_count',
            'connection_request_note_daily_limit',
            'connection_request_note_daily_send_count',
            'daily_actions_used',
            'daily_actions_limit',
            'daily_actions_remaining',
            'daily_send_reset_at',
            'available_sending_capacity',
            'action_capacity',
            'last_error',
            'created_at',
            'updated_at',
        ]
        read_only_fields = fields

    @staticmethod
    def _count(obj, field: str) -> int:
        if obj.daily_send_reset_at != timezone.localdate():
            return 0
        return getattr(obj, field, 0) or 0

    def get_daily_send_count(self, obj) -> int:
        return self._count(obj, 'daily_send_count')

    def get_message_daily_send_count(self, obj) -> int:
        return self._count(obj, 'message_daily_send_count')

    def get_inmail_daily_send_count(self, obj) -> int:
        return self._count(obj, 'inmail_daily_send_count')

    def get_connection_request_daily_send_count(self, obj) -> int:
        return self._count(obj, 'connection_request_daily_send_count')

    def get_connection_request_note_daily_send_count(self, obj) -> int:
        return self._count(obj, 'connection_request_note_daily_send_count')

    def get_daily_actions_used(self, obj) -> int:
        return (
            self._count(obj, 'message_daily_send_count')
            + self._count(obj, 'inmail_daily_send_count')
            + self._count(obj, 'connection_request_daily_send_count')
        )

    def get_daily_actions_limit(self, obj) -> int:
        return (
            (obj.message_daily_limit or 0)
            + (obj.inmail_daily_limit or 0)
            + (obj.connection_request_daily_limit or 0)
        )

    def get_daily_actions_remaining(self, obj) -> int:
        return max(0, self.get_daily_actions_limit(obj) - self.get_daily_actions_used(obj))

    def get_available_sending_capacity(self, obj) -> int:
        return max(0, obj.daily_send_limit - self._count(obj, 'daily_send_count'))

    def get_action_capacity(self, obj) -> dict:
        return {
            'message': max(0, obj.message_daily_limit - self._count(obj, 'message_daily_send_count')),
            'inmail': max(0, obj.inmail_daily_limit - self._count(obj, 'inmail_daily_send_count')),
            'connection_request': max(
                0,
                obj.connection_request_daily_limit
                - self._count(obj, 'connection_request_daily_send_count'),
            ),
            'connection_request_note': max(
                0,
                (obj.connection_request_note_daily_limit or 0)
                - self._count(obj, 'connection_request_note_daily_send_count'),
            ),
        }

    @staticmethod
    def _config(obj) -> dict:
        return obj.config if isinstance(obj.config, dict) else {}

    def get_profile_name(self, obj) -> str:
        config = self._config(obj)
        full_name = ' '.join(
            part for part in (config.get('first_name'), config.get('last_name')) if part
        ).strip()
        return (
            obj.linkedin_username
            or full_name
            or config.get('public_identifier')
            or obj.label
            or obj.unipile_account_id
            or "LinkedIn Account"
        )

    def get_profile_image_url(self, obj) -> str:
        config = self._config(obj)
        return config.get('profile_picture_url') or config.get('avatar_url') or ""

    def get_profile_headline(self, obj) -> str:
        return self._config(obj).get('headline') or ""

    def get_profile_location(self, obj) -> str:
        return self._config(obj).get('location') or ""

    def get_profile_email(self, obj) -> str:
        return self._config(obj).get('email') or ""

    def get_public_identifier(self, obj) -> str:
        return self._config(obj).get('public_identifier') or ""

    def get_profile_synced_at(self, obj) -> str:
        return self._config(obj).get('profile_synced_at') or ""

    def get_profile_sync_error(self, obj) -> str:
        return self._config(obj).get('profile_sync_error') or ""


class LinkedInSequenceStepSerializer(serializers.ModelSerializer):
    date = serializers.SerializerMethodField()
    time = serializers.SerializerMethodField()

    class Meta:
        model = LinkedInSequenceStep
        fields = [
            'id',
            'node_id',
            'step_order',
            'step_type',
            'delay_days',
            'delay_hours',
            'delay_minutes',
            'action_type',
            'condition_type',
            'next_step_yes',
            'next_step_no',
            'message_text',
            'send_note',
            'configured_at',
            'scheduled_at',
            'timezone',
            'send_time',
            'schedule_days',
            'date',
            'time',
            'is_enabled',
            'created_at',
            'updated_at',
        ]
        read_only_fields = ['id', 'created_at', 'updated_at']

    def get_date(self, obj) -> str:
        dt = obj.scheduled_at or obj.configured_at
        if not dt:
            return ""
        if obj.timezone:
            try:
                import zoneinfo
                dt = dt.astimezone(zoneinfo.ZoneInfo(obj.timezone))
            except Exception:
                pass
        return dt.strftime("%Y-%m-%d")

    def get_time(self, obj) -> str:
        dt = obj.scheduled_at or obj.configured_at
        if not dt:
            return ""
        if obj.timezone:
            try:
                import zoneinfo
                dt = dt.astimezone(zoneinfo.ZoneInfo(obj.timezone))
            except Exception:
                pass
        return dt.strftime("%H:%M")



class LinkedInSequenceSerializer(serializers.ModelSerializer):
    steps = LinkedInSequenceStepSerializer(many=True, read_only=True)
    enrollment_count = serializers.SerializerMethodField()
    remaining_daily_capacity = serializers.SerializerMethodField()

    class Meta:
        model = LinkedInSequence
        fields = [
            'id',
            'name',
            'description',
            'status',
            'sender_connection',
            'sender_pool',
            'trigger_type',
            'trigger_conditions',
            'dag_graph',
            'send_window_start',
            'send_window_end',
            'send_weekdays',
            'send_days',
            'timezone',
            'daily_limit',
            'start_date',
            'end_date',
            'min_delay_minutes',
            'max_delay_minutes',
            'daily_send_count',
            'daily_send_reset_at',
            'stop_on_reply',
            'require_consent',
            'steps',
            'enrollment_count',
            'remaining_daily_capacity',
            'created_at',
            'updated_at',
        ]
        read_only_fields = [
            'id', 'created_at', 'updated_at', 'steps',
            'enrollment_count', 'remaining_daily_capacity',
            'daily_send_count', 'daily_send_reset_at',
        ]

    def get_enrollment_count(self, obj):
        return obj.enrollments.exclude(
            status=LinkedInEnrollmentStatus.REMOVED,
        ).count()

    def get_remaining_daily_capacity(self, obj) -> int:
        return max(0, obj.daily_limit - obj.daily_send_count)


class LinkedInSequenceWriteSerializer(serializers.ModelSerializer):
    class Meta:
        model = LinkedInSequence
        fields = [
            'name',
            'description',
            'status',
            'sender_connection',
            'sender_pool',
            'trigger_type',
            'trigger_conditions',
            'dag_graph',
            'send_window_start',
            'send_window_end',
            'send_weekdays',
            'send_days',
            'timezone',
            'daily_limit',
            'start_date',
            'end_date',
            'min_delay_minutes',
            'max_delay_minutes',
            'stop_on_reply',
            'require_consent',
        ]

    def validate_daily_limit(self, value):
        if value is not None and value < 1:
            raise serializers.ValidationError('daily_limit must be at least 1.')
        if value is not None and value > 500:
            raise serializers.ValidationError('daily_limit cannot exceed 500.')
        return value

    def validate_send_weekdays(self, value):
        if value is not None:
            if not isinstance(value, list) or not all(isinstance(x, int) and 0 <= x <= 6 for x in value):
                raise serializers.ValidationError('send_weekdays must be a list of integers [0..6].')
        return value

    def validate(self, attrs):
        attrs = super().validate(attrs)
        if 'min_delay_minutes' not in attrs and 'max_delay_minutes' not in attrs:
            return attrs
        lo = attrs.get('min_delay_minutes', getattr(self.instance, 'min_delay_minutes', 10))
        hi = attrs.get('max_delay_minutes', getattr(self.instance, 'max_delay_minutes', 25))
        if lo < 1:
            raise serializers.ValidationError({'min_delay_minutes': 'Minimum delay must be at least 1 minute.'})
        if hi > MAX_ACTION_DELAY_MINUTES:
            raise serializers.ValidationError(
                {'max_delay_minutes': f'Maximum delay cannot exceed {MAX_ACTION_DELAY_MINUTES} minutes.'}
            )
        if lo > hi:
            raise serializers.ValidationError(
                {'max_delay_minutes': 'Maximum delay must be at least the minimum delay.'}
            )
        return attrs


    def validate_sender_pool(self, value):
        from apps.linkedin_campaigns.services.sender_pool import (
            validate_connection_pool_for_workspace,
        )

        workspace_id = None
        if self.instance is not None:
            workspace_id = self.instance.workspace_id
        else:
            workspace_id = self.context.get('workspace_id')
        if workspace_id is None:
            return value if isinstance(value, list) else []
        try:
            return validate_connection_pool_for_workspace(workspace_id, value)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc)) from exc

    def create(self, validated_data):
        pool = validated_data.get('sender_pool')
        instance = super().create(validated_data)
        from apps.linkedin_campaigns.services.sender_pool import sync_primary_connection_fields
        sync_primary_connection_fields(instance, pool)
        return instance

    def update(self, instance, validated_data):
        pool = validated_data.get('sender_pool', serializers.empty)
        from apps.linkedin_campaigns.services.sender_pool import (
            normalize_connection_pool,
            sync_primary_connection_fields,
        )
        previous_ids = {
            entry['connection_id']
            for entry in normalize_connection_pool(instance.sender_pool)
        }

        instance = super().update(instance, validated_data)
        if pool is not serializers.empty:
            sync_primary_connection_fields(instance, pool)

            removed_ids = previous_ids - {
                entry['connection_id']
                for entry in normalize_connection_pool(instance.sender_pool)
            }
            from apps.linkedin_campaigns.services.sender_reassignment import (
                reassign_enrollments_from_sender_account,
            )
            reassign_enrollments_from_sender_account(instance, removed_ids)
        return instance


class LinkedInSequenceEnrollmentSerializer(serializers.ModelSerializer):
    lead_name = serializers.CharField(source='lead.display_name', read_only=True)
    lead_linkedin_url = serializers.CharField(source='lead.linkedin_url', read_only=True)

    class Meta:
        model = LinkedInSequenceEnrollment
        fields = [
            'id',
            'lead',
            'lead_name',
            'lead_linkedin_url',
            'current_step_order',
            'status',
            'enrolled_at',
            'next_send_at',
            'last_sent_at',
        ]
        read_only_fields = fields


class LinkedInSendLogSerializer(serializers.ModelSerializer):
    sequence_id = serializers.SerializerMethodField()
    sequence_name = serializers.SerializerMethodField()
    step_order = serializers.SerializerMethodField()

    class Meta:
        model = LinkedInSendLog
        fields = [
            'id',
            'recipient_linkedin_url',
            'lead',
            'sequence_enrollment',
            'sequence_step',
            'sequence_id',
            'sequence_name',
            'step_order',
            'source',
            'status',
            'error_message',
            'replied_at',
            'sent_at',
            'created_at',
        ]
        read_only_fields = fields

    def get_sequence_id(self, obj):
        if obj.sequence_enrollment_id:
            return str(obj.sequence_enrollment.sequence_id)
        return None

    def get_sequence_name(self, obj):
        if obj.sequence_enrollment_id and obj.sequence_enrollment.sequence_id:
            return obj.sequence_enrollment.sequence.name
        return None

    def get_step_order(self, obj):
        if obj.sequence_step_id:
            return obj.sequence_step.step_order
        return None


class LinkedInUnsubscribeSerializer(serializers.ModelSerializer):
    class Meta:
        model = LinkedInUnsubscribe
        fields = ['id', 'linkedin_url', 'unsubscribed_at']
        read_only_fields = ['id', 'unsubscribed_at']
