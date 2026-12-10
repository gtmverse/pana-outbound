#event-management/backend/apps/users/serializers/user_serializers.py
from rest_framework import serializers
from rest_framework.exceptions import ErrorDetail
from django.contrib.auth import authenticate
from django.contrib.auth.password_validation import validate_password
from django.contrib.auth.tokens import default_token_generator
from django.utils.http import urlsafe_base64_decode
from django.utils.encoding import force_str
from django.utils import timezone
from apps.users.models import User, OTP, AuthAudit
from apps.leads.validators import validate_name, validate_company
from zoneinfo import available_timezones

class UserSerializer(serializers.ModelSerializer):
    """User serializer."""
    first_name = serializers.SerializerMethodField()
    last_name = serializers.SerializerMethodField()
    company = serializers.SerializerMethodField()
    timezone = serializers.SerializerMethodField()
    role = serializers.SerializerMethodField()
    bio = serializers.SerializerMethodField()
    avatar = serializers.SerializerMethodField()
    workspace_onboarding_exempt = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = [
            'id', 'email', 'phone', 'name', 'first_name', 'last_name', 'company',
            'timezone', 'role', 'bio', 'avatar', 'workspace_onboarding_exempt',
            'is_active', 'is_signup_completed', 'metadata', 'created_at',
        ]
        read_only_fields = [
            'id', 'avatar', 'created_at', 'is_signup_completed',
            'workspace_onboarding_exempt',
        ]
    
    def get_avatar(self, obj):
        # profile_picture (uploaded) > google_picture; null → UI uses initials
        profile_pic = obj.metadata.get('profile_picture')
        if profile_pic:
            return profile_pic
        google_pic = obj.metadata.get('google_picture')
        if google_pic:
            return google_pic
        return None
    
    def get_first_name(self, obj):
        return obj.metadata.get('first_name', '')
    
    def get_last_name(self, obj):
        return obj.metadata.get('last_name', '')
    
    def get_company(self, obj):
        return obj.metadata.get('company', '')
    
    def get_timezone(self, obj):
        return obj.metadata.get('timezone', 'UTC')
    
    def get_role(self, obj):
        return obj.metadata.get('role', '')
    
    def get_bio(self, obj):
        return obj.metadata.get('bio', '')

    def get_workspace_onboarding_exempt(self, obj):
        return bool((obj.metadata or {}).get("workspace_onboarding_exempt"))

class UserUpdateSerializer(serializers.ModelSerializer):
    """User update serializer - allows updating profile fields."""
    first_name = serializers.CharField(required=False, allow_blank=True)
    last_name = serializers.CharField(required=False, allow_blank=True)
    company = serializers.CharField(required=False, allow_blank=True)
    timezone = serializers.CharField(required=False, allow_blank=True)
    role = serializers.CharField(required=False, allow_blank=True)
    bio = serializers.CharField(required=False, allow_blank=True)
    profile_picture = serializers.URLField(required=False, allow_blank=True)

    class Meta:
        model = User
        fields = ['name', 'phone', 'first_name', 'last_name', 'company', 'timezone', 'role', 'bio', 'profile_picture']

    def validate_timezone(self, value):
        value = value.strip()

        if not value:
            return value

        if value not in available_timezones():
            raise serializers.ValidationError("Invalid timezone.")

        return value

    def validate_name(self, value):
        return validate_name(value, "Name")

    def validate_first_name(self, value):
        return validate_name(value, "First name")

    def validate_last_name(self, value):
        return validate_name(value, "Last name")
    

    def update(self, instance, validated_data):
        instance.name = validated_data.get('name', instance.name)
        instance.phone = validated_data.get('phone', instance.phone)

        if 'first_name' in validated_data:
            instance.metadata['first_name'] = validated_data['first_name']
        if 'last_name' in validated_data:
            instance.metadata['last_name'] = validated_data['last_name']
        if 'company' in validated_data:
            instance.metadata['company'] = validated_data['company']
        if 'timezone' in validated_data:
            instance.metadata['timezone'] = validated_data['timezone']
        if 'role' in validated_data:
            instance.metadata['role'] = validated_data['role']
        if 'bio' in validated_data:
            instance.metadata['bio'] = validated_data['bio']
        if 'profile_picture' in validated_data:
            instance.metadata['profile_picture'] = validated_data['profile_picture'] or None

        instance.save()
        return instance


class LoginErrorCode:
    USER_NOT_FOUND = 'USER_NOT_FOUND'
    INVALID_CREDENTIALS = 'INVALID_CREDENTIALS'
    ACCOUNT_DISABLED = 'ACCOUNT_DISABLED'
    ACCOUNT_SCHEDULED_FOR_DELETION = 'ACCOUNT_SCHEDULED_FOR_DELETION'
    MISSING_CREDENTIALS = 'MISSING_CREDENTIALS'

    MESSAGES = {
        USER_NOT_FOUND: 'No account found with this email. Contact support to get access.',
        INVALID_CREDENTIALS: 'Invalid email or password.',
        ACCOUNT_DISABLED: 'User account is disabled.',
        ACCOUNT_SCHEDULED_FOR_DELETION: (
            'This account is scheduled for deletion. '
            'Check your email for a cancellation link.'
        ),
        MISSING_CREDENTIALS: 'Must include "email" and "password".',
    }


def _raise_login_error(code: str) -> None:
    raise serializers.ValidationError(ErrorDetail(LoginErrorCode.MESSAGES[code], code=code))


class LoginSerializer(serializers.Serializer):
    """Login serializer."""
    email = serializers.EmailField(required=False, allow_blank=True)
    password = serializers.CharField(
        write_only=True,
        required=False,
        allow_blank=True,
        style={'input_type': 'password'},
    )

    # Backward-compatible alias used by auth_login tests and callers.
    USER_NOT_FOUND_MESSAGE = LoginErrorCode.MESSAGES[LoginErrorCode.USER_NOT_FOUND]

    def validate(self, attrs):
        email = (attrs.get('email') or '').strip().lower()
        password = attrs.get('password') or ''

        if not email or not password:
            _raise_login_error(LoginErrorCode.MISSING_CREDENTIALS)

        attrs['email'] = email
        attrs['password'] = password

        user = authenticate(request=self.context.get('request'), username=email, password=password)
        if not user:
            try:
                user_exists = User.objects.get(email=email)
                if user_exists.deletion_scheduled_at:
                    _raise_login_error(LoginErrorCode.ACCOUNT_SCHEDULED_FOR_DELETION)
                if not user_exists.is_active:
                    _raise_login_error(LoginErrorCode.ACCOUNT_DISABLED)
                _raise_login_error(LoginErrorCode.INVALID_CREDENTIALS)
            except User.DoesNotExist:
                _raise_login_error(LoginErrorCode.USER_NOT_FOUND)
        if user.deletion_scheduled_at:
            _raise_login_error(LoginErrorCode.ACCOUNT_SCHEDULED_FOR_DELETION)
        attrs['user'] = user

        return attrs

    @staticmethod
    def parse_errors(errors) -> tuple[str, str | None]:
        """Return (message, code) from serializer.errors."""

        def first_item(value):
            if isinstance(value, list) and value:
                return value[0]
            return value

        non_field_errors = errors.get('non_field_errors')
        if non_field_errors:
            detail = first_item(non_field_errors)
            if isinstance(detail, ErrorDetail):
                return str(detail), detail.code
            return str(detail), None

        for field_errors in errors.values():
            detail = first_item(field_errors)
            if detail:
                if isinstance(detail, ErrorDetail):
                    return str(detail), detail.code
                return str(detail), None

        return LoginErrorCode.MESSAGES[LoginErrorCode.INVALID_CREDENTIALS], LoginErrorCode.INVALID_CREDENTIALS

class OTPRequestSerializer(serializers.Serializer):
    email = serializers.EmailField()
    def validate_email(self, value):
        return value.strip().lower()

class OTPVerifySerializer(serializers.Serializer):
    email = serializers.EmailField()
    code = serializers.CharField(max_length=6, min_length=6)
    password = serializers.CharField(write_only=True, required=False, validators=[validate_password])

    def validate(self, attrs):
        email = attrs.get('email', '').strip().lower()
        code = attrs.get('code')
        password = attrs.get('password')
        attrs['email'] = email
        
        try:
            # Fetch all valid OTPs for this email
            otp_list = OTP.objects.filter(
                email=email,
                purpose=OTP.PURPOSE_AUTH,
                used=False,
            ).order_by('-created_at')
            otp = None
            for o in otp_list:
                if o.is_valid() and o.check_code(code):
                    otp = o
                    break
            
            if not otp:
                raise serializers.ValidationError('Invalid or expired OTP code.')
            
            attrs['otp'] = otp
            
            # Find or create user
            user, created = User.objects.get_or_create(
                email=email,
                defaults={'name': email.split('@')[0]}
            )
            
            if not user.is_active:
                raise serializers.ValidationError('User account is disabled.')
                
            # If password provided, set it (especially for users created via OTP/Mobile)
            if password:
                user.set_password(password)
                user.save()
                
            attrs['user'] = user
        except serializers.ValidationError:
            raise
        except Exception as e:
            raise serializers.ValidationError('Invalid OTP code.')
        return attrs

class SignupSerializer(serializers.Serializer):
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True, validators=[validate_password])
    first_name = serializers.CharField(max_length=255, required=False, allow_blank=True)
    last_name = serializers.CharField(max_length=255, required=False, allow_blank=True)
    name = serializers.CharField(max_length=255, required=False, allow_blank=True)
    company = serializers.CharField(max_length=255, required=False, allow_blank=True)
    company_name = serializers.CharField(max_length=255, required=False, allow_blank=True)
    workspace_name = serializers.CharField(max_length=255, required=False, allow_blank=True)

    def validate_name(self, value):
        return validate_name(value, "Name")

    def validate_first_name(self, value):
        return validate_name(value, "First name")

    def validate_last_name(self, value):
        return validate_name(value, "Last name")
    
    def validate_company_name(self, value):
        return validate_company(value)

    def validate(self, attrs):
        company = (attrs.get("company_name") or attrs.get("company") or "").strip()
        if self.context.get("require_company", True):
            if not company:
                raise serializers.ValidationError(
                    {"company_name": "Company name is required."}
                )
            attrs["company"] = company
            return attrs

        if company:
            attrs["company"] = company
        return attrs

    def validate_email(self, value):
        # Normalize email to lowercase
        email = value.strip().lower()
        # Allow signup if user doesn't exist OR if user exists but hasn't completed signup
        user = User.objects.filter(email=email).first()
        if user and user.is_signup_completed:
            raise serializers.ValidationError("A user with this email already exists.")
        return email

    def create(self, validated_data):
        validated_data.pop("workspace_name", None)
        validated_data.pop("company_name", None)
        company = validated_data.pop("company", None)
        password = validated_data.pop("password")
        first_name = validated_data.pop('first_name', '')
        last_name = validated_data.pop('last_name', '')
        name = validated_data.pop('name', None)
        email = validated_data.get('email')
        
        # Combine first_name and last_name into name if name not provided
        if not name:
            name = f"{first_name} {last_name}".strip()
            if not name:
                name = email.split('@')[0]
        
        # Store metadata
        metadata = validated_data.get('metadata', {})
        if first_name:
            metadata['first_name'] = first_name
        if last_name:
            metadata['last_name'] = last_name
        if company:
            metadata['company'] = company
        validated_data['metadata'] = metadata
        validated_data['name'] = name
        validated_data['is_signup_completed'] = True

        # Check if user already exists (e.g. from mobile/OTP verification)
        user = User.objects.filter(email=email).first()
        if user:
            # Update existing user
            user.name = name
            user.metadata.update(metadata)
            user.set_password(password)
            user.is_signup_completed = True
            user.save()
        else:
            # Create new user
            user = User.objects.create_user(password=password, **validated_data)

        return user

class MeSerializer(serializers.Serializer):
    """User profile with workspace info serializer."""
    user = UserSerializer()
    # Avoid circular import at module level if possible, or use string reference if DRF supported it better for Serializers, but here we just import
    # We will import inside the method to be safe or rely on the fact that workspace_serializers doesn't import this file
    memberships = serializers.SerializerMethodField()
    active_workspace = serializers.SerializerMethodField()
    roles = serializers.SerializerMethodField()
    permissions = serializers.SerializerMethodField()
    platform_access = serializers.SerializerMethodField()

    def get_memberships(self, obj):
        from apps.workspaces.serializers.workspace_serializers import WorkspaceMembershipSerializer
        return WorkspaceMembershipSerializer(obj['memberships'], many=True).data

    def get_active_workspace(self, obj):
        if not obj.get('active_workspace'): return None
        from apps.workspaces.serializers.workspace_serializers import WorkspaceSerializer
        return WorkspaceSerializer(obj['active_workspace']).data

    def get_roles(self, obj):
        return {
            str(membership.workspace.id): membership.role
            for membership in obj['memberships']
        }

    def get_permissions(self, obj):
        user = obj['user']
        permissions = {
            'is_superuser': user.is_superuser,
            'is_staff': user.is_staff,
        }
        if obj.get('active_workspace'):
            active_membership = next(
                (m for m in obj['memberships'] if m.workspace.id == obj['active_workspace'].id),
                None
            )
            if active_membership:
                from common.permissions_service import effective_role, get_role_permissions

                role = effective_role(active_membership)
                permissions['workspace_role'] = role
                permissions['is_workspace_admin'] = role == 'admin'
                # Resolved {area: {read, create, edit, delete}} for this role.
                permissions['modules'] = get_role_permissions(active_membership)
        return permissions

    def get_platform_access(self, obj):
        from common.platform_permissions import platform_access_payload

        return platform_access_payload(obj["user"])

class PasswordResetRequestSerializer(serializers.Serializer):
    email = serializers.EmailField()

    def validate_email(self, value):
        return value.strip().lower()

class PasswordResetConfirmSerializer(serializers.Serializer):
    uidb64 = serializers.CharField()
    token = serializers.CharField()
    new_password = serializers.CharField(write_only=True, validators=[validate_password])

    def validate(self, attrs):
        try:
            uid = force_str(urlsafe_base64_decode(attrs['uidb64']))
            user = User.objects.get(pk=uid)
        except (TypeError, ValueError, OverflowError, User.DoesNotExist):
            raise serializers.ValidationError({'detail': 'Invalid reset link.'})

        if not default_token_generator.check_token(user, attrs['token']):
            raise serializers.ValidationError({'detail': 'Invalid or expired reset token.'})

        attrs['user'] = user
        return attrs

    def save(self):
        user = self.validated_data['user']
        user.set_password(self.validated_data['new_password'])
        user.save()
        return user
