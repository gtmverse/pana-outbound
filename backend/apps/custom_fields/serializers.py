from rest_framework import serializers
from .models import CustomField

class CustomFieldSerializer(serializers.ModelSerializer):
    class Meta:
        model = CustomField
        fields = [
            'id', 'workspace', 'category', 'label', 'name', 
            'type', 'required', 'placeholder', 'options', 
            'order', 'is_active', 'created_at', 'updated_at'
        ]
        read_only_fields = ['id', 'created_at', 'updated_at']

    def validate_name(self, value):
        # Ensure name doesn't clash with built-in fields
        # This is a simplified check
        forbidden_names = ['first_name', 'last_name', 'email', 'phone', 'company', 'job_title']
        if value in forbidden_names:
            raise serializers.ValidationError(f"'{value}' is a reserved field name.")
        return value
