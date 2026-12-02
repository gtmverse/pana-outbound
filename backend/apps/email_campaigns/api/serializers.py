from rest_framework import serializers

from apps.email_campaigns.models import (
    EmailCampaign,
    EmailSendLog,
    EmailSequence,
    EmailUnsubscribe,
    MailboxConnection,
    SequenceEnrollment,
    SequenceStep,
)


class MailboxConnectionSerializer(serializers.ModelSerializer):
    """Safe mailbox metadata — never exposes OAuth tokens or SMTP passwords."""

    class Meta:
        model = MailboxConnection
        fields = [
            'id',
            'provider',
            'auth_type',
            'label',
            'email_address',
            'display_name',
            'status',
            'is_default',
            'config',
            'expires_at',
            'daily_send_count',
            'daily_send_limit',
            'last_error',
            'origin',
            'warmup_status',
            'health_score',
            'paused_reason',
            'created_at',
            'updated_at',
        ]
        read_only_fields = fields

    def to_representation(self, instance):
        data = super().to_representation(instance)
        # Strip any accidental secret keys from config.
        config = dict(data.get('config') or {})
        for secret_key in (
            'password',
            'app_password',
            'imap_password',
            'access_token',
            'refresh_token',
        ):
            config.pop(secret_key, None)
        data['config'] = {
            k: config[k]
            for k in (
                'preset',
                'host',
                'port',
                'encryption',
                'username',
                'from_email',
                'imap_enabled',
                'imap_host',
                'imap_port',
                'imap_encryption',
                'imap_username',
            )
            if k in config
        }
        return data


class SequenceStepSerializer(serializers.ModelSerializer):
    class Meta:
        model = SequenceStep
        fields = [
            'id',
            'step_order',
            'delay_days',
            'delay_hours',
            'subject',
            'body_html',
            'email_template',
            'signature_id',
            'signature_name',
            'signature_html',
            'signature_size',
            'is_enabled',
            'created_at',
            'updated_at',
        ]
        read_only_fields = ['id', 'created_at', 'updated_at']


class EmailSequenceSerializer(serializers.ModelSerializer):
    steps = SequenceStepSerializer(many=True, read_only=True)
    enrollment_count = serializers.SerializerMethodField()

    class Meta:
        model = EmailSequence
        fields = [
            'id',
            'name',
            'description',
            'status',
            'sender_connection',
            'sender_pool',
            'trigger_type',
            'trigger_conditions',
            'send_window_start',
            'send_window_end',
            'send_weekdays',
            'timezone',
            'require_consent',
            'steps',
            'enrollment_count',
            'created_at',
            'updated_at',
        ]
        read_only_fields = ['id', 'created_at', 'updated_at', 'steps', 'enrollment_count']

    def get_enrollment_count(self, obj):
        return obj.enrollments.exclude(status='removed').count()


class EmailSequenceWriteSerializer(serializers.ModelSerializer):
    class Meta:
        model = EmailSequence
        fields = [
            'name',
            'description',
            'status',
            'sender_connection',
            'sender_pool',
            'trigger_type',
            'trigger_conditions',
            'send_window_start',
            'send_window_end',
            'send_weekdays',
            'timezone',
            'require_consent',
        ]

    def validate_send_weekdays(self, value):
        if value in (None, ''):
            return []
        if not isinstance(value, list):
            raise serializers.ValidationError('send_weekdays must be a list of integers.')
        cleaned = []
        for item in value:
            try:
                day = int(item)
            except (TypeError, ValueError) as exc:
                raise serializers.ValidationError(
                    'Each weekday must be an integer 0–6 (Mon–Sun).'
                ) from exc
            if day < 0 or day > 6:
                raise serializers.ValidationError(
                    'Each weekday must be an integer 0–6 (Mon–Sun).'
                )
            if day not in cleaned:
                cleaned.append(day)
        return cleaned

    def validate_sender_pool(self, value):
        from apps.email_campaigns.services.sender_pool import (
            validate_sender_pool_for_workspace,
        )

        workspace_id = None
        if self.instance is not None:
            workspace_id = self.instance.workspace_id
        else:
            workspace_id = self.context.get('workspace_id')
        if workspace_id is None:
            return value if isinstance(value, list) else []
        try:
            return validate_sender_pool_for_workspace(workspace_id, value)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc)) from exc

    def validate(self, attrs):
        from apps.email_campaigns.models import SequenceStatus
        from apps.email_campaigns.services.sequence_ops import (
            CAPACITY_EDIT_FIELDS,
            PAUSE_BEFORE_CAPACITY_EDIT_MESSAGE,
        )

        attrs = super().validate(attrs)
        instance = self.instance
        if instance is None or instance.status != SequenceStatus.ACTIVE:
            return attrs
        touched = set(attrs.keys()) & CAPACITY_EDIT_FIELDS
        if touched:
            raise serializers.ValidationError(PAUSE_BEFORE_CAPACITY_EDIT_MESSAGE)
        return attrs

    def create(self, validated_data):
        pool = validated_data.get('sender_pool')
        instance = super().create(validated_data)
        return self._sync_primary_sender(instance, pool)

    def update(self, instance, validated_data):
        from apps.email_campaigns.services.sequence_ops import (
            capacity_schedule_signature,
            rebalance_active_sequence_after_capacity_change,
        )

        previous_signature = capacity_schedule_signature(instance)
        pool = validated_data.get('sender_pool', serializers.empty)
        instance = super().update(instance, validated_data)
        if pool is not serializers.empty:
            instance = self._sync_primary_sender(instance, pool)
        rebalanced = rebalance_active_sequence_after_capacity_change(
            instance,
            previous_signature=previous_signature,
        )
        # Surface to the view so the API can tell the client the queue was paced.
        instance._schedule_rebalanced = rebalanced
        return instance

    def _sync_primary_sender(self, instance, pool):
        from apps.email_campaigns.services.sender_pool import sync_primary_sender_fields

        sync_primary_sender_fields(instance, pool)
        return instance



class SequenceEnrollmentSerializer(serializers.ModelSerializer):
    lead_name = serializers.CharField(source='lead.display_name', read_only=True)
    lead_email = serializers.CharField(source='lead.email', read_only=True)

    class Meta:
        model = SequenceEnrollment
        fields = [
            'id',
            'lead',
            'lead_name',
            'lead_email',
            'current_step_order',
            'status',
            'enrolled_at',
            'next_send_at',
            'last_sent_at',
        ]
        read_only_fields = fields


class EmailCampaignSerializer(serializers.ModelSerializer):
    class Meta:
        model = EmailCampaign
        fields = [
            'id',
            'name',
            'subject',
            'body_html',
            'email_template',
            'sender_connection',
            'sender_pool',
            'audience_filter',
            'require_consent',
            'timezone',
            'send_window_start',
            'send_window_end',
            'per_mailbox_daily_limit',
            'status',
            'scheduled_at',
            'started_at',
            'completed_at',
            'total_recipients',
            'sent_count',
            'failed_count',
            'skipped_count',
            'opened_count',
            'clicked_count',
            'created_at',
            'updated_at',
        ]
        read_only_fields = [
            'id',
            'status',
            'started_at',
            'completed_at',
            'total_recipients',
            'sent_count',
            'failed_count',
            'skipped_count',
            'opened_count',
            'clicked_count',
            'created_at',
            'updated_at',
        ]


class EmailCampaignWriteSerializer(serializers.ModelSerializer):
    class Meta:
        model = EmailCampaign
        fields = [
            'name',
            'subject',
            'body_html',
            'email_template',
            'sender_connection',
            'sender_pool',
            'audience_filter',
            'require_consent',
            'timezone',
            'send_window_start',
            'send_window_end',
            'per_mailbox_daily_limit',
            'scheduled_at',
        ]

    def validate_per_mailbox_daily_limit(self, value):
        from apps.email_campaigns.services.broadcast import (
            MAX_PER_MAILBOX_DAILY,
            MIN_PER_MAILBOX_DAILY,
            clamp_per_mailbox_daily_limit,
        )

        if value is None:
            return value
        clamped = clamp_per_mailbox_daily_limit(value)
        if int(value) != clamped:
            raise serializers.ValidationError(
                f'per_mailbox_daily_limit must be between '
                f'{MIN_PER_MAILBOX_DAILY} and {MAX_PER_MAILBOX_DAILY}'
            )
        return clamped

    def validate_sender_pool(self, value):
        from apps.email_campaigns.services.sender_pool import (
            validate_sender_pool_for_workspace,
        )

        workspace_id = None
        if self.instance is not None:
            workspace_id = self.instance.workspace_id
        else:
            workspace_id = self.context.get('workspace_id')
        if workspace_id is None:
            return value if isinstance(value, list) else []
        try:
            return validate_sender_pool_for_workspace(workspace_id, value)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc)) from exc

    def create(self, validated_data):
        pool = validated_data.get('sender_pool')
        instance = super().create(validated_data)
        from apps.email_campaigns.services.sender_pool import sync_primary_sender_fields

        sync_primary_sender_fields(instance, pool)
        return instance

    def update(self, instance, validated_data):
        pool = validated_data.get('sender_pool', serializers.empty)
        instance = super().update(instance, validated_data)
        if pool is not serializers.empty:
            from apps.email_campaigns.services.sender_pool import sync_primary_sender_fields

            sync_primary_sender_fields(instance, pool)
        return instance



class EmailSendLogSerializer(serializers.ModelSerializer):
    sequence_id = serializers.SerializerMethodField()
    sequence_name = serializers.SerializerMethodField()
    step_order = serializers.SerializerMethodField()

    class Meta:
        model = EmailSendLog
        fields = [
            'id',
            'recipient_email',
            'lead',
            'campaign',
            'sequence_enrollment',
            'sequence_step',
            'sequence_id',
            'sequence_name',
            'step_order',
            'source',
            'status',
            'error_message',
            'opened_at',
            'clicked_at',
            'replied_at',
            'bounced_at',
            'bounce_type',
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


class EmailUnsubscribeSerializer(serializers.ModelSerializer):
    class Meta:
        model = EmailUnsubscribe
        fields = ['id', 'email', 'source', 'unsubscribed_at']
        read_only_fields = ['id', 'source', 'unsubscribed_at']
