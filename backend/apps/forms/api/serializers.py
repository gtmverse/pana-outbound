from rest_framework import serializers
from ..models import Form, FormSubmission
from ..services.attribution import normalize_submission_attribution
from ..services.form_settings_helpers import validate_form_settings
from common.email_domain import is_business_email
from common.url_validation import validate_redirect_url

BUSINESS_EMAIL_ONLY_ERROR = 'Only business email addresses are supported'


class FormSerializer(serializers.ModelSerializer):
    submission_count = serializers.SerializerMethodField()
    created_by_name = serializers.CharField(
        source='created_by.name', read_only=True, allow_null=True
    )

    class Meta:
        model = Form
        fields = '__all__'
        read_only_fields = ('id', 'workspace', 'created_by', 'view_count', 'created_at', 'updated_at')

    def get_submission_count(self, obj):
        return obj.submissions.count()

    def validate_settings(self, value):
        if not isinstance(value, dict):
            return value
        redirect_url = value.get('redirect_url')
        if redirect_url:
            validate_redirect_url(redirect_url)
        workspace_id = None
        view = self.context.get('view')
        if view:
            workspace_id = view.kwargs.get('workspace_id')
        if not workspace_id and self.instance:
            workspace_id = self.instance.workspace_id
        if workspace_id:
            try:
                value = validate_form_settings(value, workspace_id)
            except ValueError as exc:
                raise serializers.ValidationError({'settings': str(exc)}) from exc
        return value


class PublicFormSerializer(serializers.ModelSerializer):
    """Minimal serializer for public form rendering — no internal metadata exposed."""

    class Meta:
        model = Form
        fields = ('id', 'name', 'description', 'fields', 'settings', 'module')


class FormSubmissionSerializer(serializers.ModelSerializer):
    class Meta:
        model = FormSubmission
        fields = '__all__'
        read_only_fields = (
            'id',
            'form',
            'data',
            'attribution',
            'converted_to_lead',
            'lead',
            'registration_status',
            'submitted_at',
        )


class FormSubmissionSpamUpdateSerializer(serializers.ModelSerializer):
    class Meta:
        model = FormSubmission
        fields = ('is_spam',)


class FormGenerateFromPromptSerializer(serializers.Serializer):
    prompt = serializers.CharField(min_length=10, max_length=2000)
    module = serializers.ChoiceField(
        choices=["leads", "events", "demo_bookings"],
    )


class FormRefineFromPromptSerializer(serializers.Serializer):
    prompt = serializers.CharField(min_length=3, max_length=2000)


class FormSubmissionCreateSerializer(serializers.Serializer):
    data = serializers.DictField(help_text='Field id → value mapping')
    event_id = serializers.UUIDField(required=False, allow_null=True)
    attribution = serializers.DictField(required=False, allow_null=True)
    invite_token = serializers.CharField(required=False, allow_null=True, allow_blank=True)

    def validate_attribution(self, value):
        if value in (None, {}):
            return {}
        return normalize_submission_attribution(value)

    def validate(self, attrs):
        form = self.context['form']
        if form.status != 'published':
            raise serializers.ValidationError('This form is not accepting submissions.')

        fields = form.fields or []
        field_defs = {
            f.get('id'): f for f in fields
            if isinstance(f, dict) and f.get('id')
        }
        skip_types = {'heading', 'divider', 'embed'}
        required_fields = [
            f['id'] for f in fields
            if isinstance(f, dict) and f.get('required') and f.get('type') not in skip_types and f.get('id')
        ]

        data = attrs.get('data') or {}
        missing = []
        for fid in required_fields:
            fd = field_defs.get(fid) or {}
            ftype = fd.get('type')
            v = data.get(fid)
            if ftype == 'checkbox':
                if v is not True:
                    missing.append(fid)
            elif ftype == 'multiselect':
                if not v:
                    missing.append(fid)
            elif ftype == 'number':
                if v is None or v == '':
                    missing.append(fid)
            else:
                if v is None or v == '':
                    missing.append(fid)
                elif isinstance(v, list) and len(v) == 0:
                    missing.append(fid)

        if missing:
            raise serializers.ValidationError(
                {'data': f'Required fields missing: {missing}'}
            )

        business_email_errors = {}
        for f in fields:
            if not isinstance(f, dict) or f.get('type') != 'email':
                continue
            if not f.get('business_email_only') or not f.get('id'):
                continue
            fid = f['id']
            raw = data.get(fid)
            if raw is None or raw == '':
                continue
            email = str(raw).strip()
            if email and not is_business_email(email):
                business_email_errors[fid] = BUSINESS_EMAIL_ONLY_ERROR

        if business_email_errors:
            raise serializers.ValidationError({'data': business_email_errors})

        return attrs


class FormCreateFromTemplateSerializer(serializers.Serializer):
    template_key = serializers.CharField(max_length=64)
    name = serializers.CharField(max_length=200, required=False, allow_blank=True)
    event_id = serializers.UUIDField(required=False, allow_null=True)
    publish = serializers.BooleanField(required=False, default=True)
