from rest_framework import serializers
from apps.emails.models import EmailTemplate, EmailTrigger


class EmailTriggerSerializer(serializers.ModelSerializer):
    """Serializer for EmailTrigger model."""
    trigger_type_display = serializers.CharField(
        source='get_trigger_type_display',
        read_only=True
    )
    
    class Meta:
        model = EmailTrigger
        fields = [
            'id',
            'trigger_type',
            'trigger_type_display',
            'conditions',
            'delay_minutes',
            'is_enabled',
            'created_at',
            'updated_at',
        ]
        read_only_fields = ['id', 'created_at', 'updated_at']


class EmailTemplateSerializer(serializers.ModelSerializer):
    """Serializer for EmailTemplate model."""
    triggers = EmailTriggerSerializer(many=True, read_only=True)
    category_display = serializers.CharField(
        source='get_category_display',
        read_only=True
    )
    created_by_name = serializers.SerializerMethodField()
    available_variables = serializers.SerializerMethodField()
    
    class Meta:
        model = EmailTemplate
        fields = [
            'id',
            'name',
            'category',
            'category_display',
            'subject',
            'body_html',
            'body_text',
            'variables',
            'available_variables',
            'is_active',
            'is_default',
            'triggers',
            'created_by',
            'created_by_name',
            'created_at',
            'updated_at',
        ]
        read_only_fields = ['id', 'created_by', 'created_at', 'updated_at', 'is_default']
    
    def get_created_by_name(self, obj):
        if obj.created_by:
            return obj.created_by.name or obj.created_by.email
        return None
    
    def get_available_variables(self, obj):
        return EmailTemplate.get_variables_for_category(obj.category)


class EmailTemplateCreateSerializer(serializers.ModelSerializer):
    """Serializer for creating EmailTemplate."""
    triggers = serializers.ListField(
        child=serializers.DictField(),
        required=False,
        write_only=True
    )
    
    class Meta:
        model = EmailTemplate
        fields = [
            'id',
            'name',
            'category',
            'subject',
            'body_html',
            'body_text',
            'is_active',
            'triggers',
        ]
        read_only_fields = ['id']

    def validate_name(self, value):
        workspace = self.context.get("workspace")
        if not workspace:
            return value

        name = (value or "").strip()
        if not name:
            raise serializers.ValidationError("Template name is required.")

        qs = EmailTemplate.objects.filter(workspace=workspace, name=name)
        if self.instance:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError(
                "A template with this name already exists in this workspace."
            )
        return name
    
    def create(self, validated_data):
        triggers_data = validated_data.pop('triggers', [])
        template = EmailTemplate.objects.create(**validated_data)
        
        # Create triggers
        for trigger_data in triggers_data:
            EmailTrigger.objects.create(
                template=template,
                trigger_type=trigger_data.get('trigger_type'),
                conditions=trigger_data.get('conditions', {}),
                delay_minutes=trigger_data.get('delay_minutes', 0),
                is_enabled=trigger_data.get('is_enabled', True),
            )
        
        return template
    
    def update(self, instance, validated_data):
        triggers_data = validated_data.pop('triggers', None)
        
        # Update template fields
        for attr, value in validated_data.items():
            setattr(instance, attr, value)
        instance.save()
        
        # Update triggers if provided
        if triggers_data is not None:
            # Remove existing triggers
            instance.triggers.all().delete()
            
            # Create new triggers
            for trigger_data in triggers_data:
                EmailTrigger.objects.create(
                    template=instance,
                    trigger_type=trigger_data.get('trigger_type'),
                    conditions=trigger_data.get('conditions', {}),
                    delay_minutes=trigger_data.get('delay_minutes', 0),
                    is_enabled=trigger_data.get('is_enabled', True),
                )
        
        return instance

    def validate_triggers(self, value):
        for trigger in value:
            conditions = trigger.get("conditions", {})

            selected_members = conditions.get("selected_members", [])

            if selected_members and not isinstance(selected_members, list):
                raise serializers.ValidationError(
                    "selected_members must be a list"
                )

        return value


class VariablesSerializer(serializers.Serializer):
    """Serializer for available variables response."""
    category = serializers.CharField()
    variables = serializers.ListField(child=serializers.DictField())
