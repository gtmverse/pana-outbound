# event-management/backend/apps/users/api/business_card.py
import json
import logging
import re

import requests
from django.conf import settings
from django.http import HttpResponse
from django.utils.text import get_valid_filename
from rest_framework import status, serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from ..models import BusinessCard, User, BusinessCardTemplate
from ..services.lead_capture import merge_lead_capture_config
from apps.workspaces.models import Workspace
from apps.users.models import BusinessCardImage

logger = logging.getLogger(__name__)


def _mutable_request_data(request):
    """Copy request.data so we can pop/fill fields without mutating an immutable mapping."""
    raw = request.data
    if hasattr(raw, "copy"):
        copied = raw.copy()
        if hasattr(copied, "dict"):
            return copied.dict()
        return copied
    return dict(raw)


def ensure_business_card_for_template_editor(request_user, workspace_id, template):
    """
    When an admin creates or updates a workspace template, ensure they have a
    BusinessCard linked to that template so public /bc/{uuid} and QR work in
    Sharing without a separate "create card" step.
    """
    if not request_user or not getattr(request_user, "email", None):
        logger.warning("ensure_business_card_for_template_editor: skip (no user email)")
        return None
    from apps.workspaces.models import Workspace

    try:
        workspace = Workspace.objects.get(id=workspace_id)
    except Workspace.DoesNotExist:
        return None

    existing = BusinessCard.objects.filter(
        user=request_user, workspace=workspace
    ).first()
    if existing:
        existing.template = template
        existing.layout_id = template.layout_id
        existing.colors = template.colors or {}
        existing.template_config_version = template.config_version
        existing.save(
            update_fields=[
                "template",
                "layout_id",
                "colors",
                "template_config_version",
                "updated_at",
            ]
        )
        return existing

    from apps.billing.entitlements import check_digital_cards

    if not check_digital_cards(workspace, delta=1).allowed:
        logger.info(
            "ensure_business_card_for_template_editor: skip create, "
            "digital_cards quota reached for workspace %s",
            workspace_id,
        )
        return None

    full_name = (getattr(request_user, "name", None) or "").strip()
    if not full_name:
        local = (request_user.email or "").split("@")[0].replace(".", " ").replace("_", " ")
        full_name = local.title() if local.strip() else "Member"

    return BusinessCard.objects.create(
        user=request_user,
        workspace=workspace,
        full_name=full_name,
        work_email=request_user.email,
        template=template,
        layout_id=template.layout_id,
        colors=template.colors or {},
        social_links=[],
        template_config_version=template.config_version,
    )


def user_profile_avatar_url_for_business_card(business_card):
    """
    The linked workspace member's account photo only — ignores card_avatar_url.
    Use for listings and anywhere the member identity should not show the card-only override.
    """
    if not business_card:
        return None
    user = getattr(business_card, "user", None)
    if not user:
        return None
    metadata = getattr(user, "metadata", None) or {}
    profile_pic = metadata.get("profile_picture")
    if profile_pic:
        return profile_pic
    google_pic = metadata.get("google_picture")
    if google_pic:
        return google_pic
    return None


def resolve_business_card_avatar_url(business_card, tpl_obj=None):
    """
    Avatar for previews and image generation: optional card override,
    then user's profile_picture / google_picture. When None, clients should show
    initials; server-side renderers may synthesize an avatar from name.
    """
    if not business_card:
        return None
    custom = getattr(business_card, "card_avatar_url", None)
    if custom and str(custom).strip():
        return str(custom).strip()
    user = getattr(business_card, "user", None)
    if user is not None:
        metadata = getattr(user, "metadata", None) or {}
        pic = metadata.get("profile_picture") or metadata.get("google_picture")
        if pic:
            return pic
        
    # 3. ✅ Template fallback (LAST)
    if tpl_obj:
        sample_avatar = getattr(tpl_obj, "sample_avatar_image_url", None)
        if sample_avatar and str(sample_avatar).strip():
            return str(sample_avatar).strip()
        
    return None


class BusinessCardTemplateSerializer(serializers.ModelSerializer):
    """Serializer for BusinessCardTemplate model."""

    class Meta:
        model = BusinessCardTemplate
        fields = [
            'id', 'workspace', 'name', 'layout_id', 'colors',
            'banner_image_url',
            'sample_avatar_image_url',
            'sample_company_logo_url',
            'sample_badge_logo_url',
            'virtual_background_image_url',
            'sample_social_links',
            'common_social_links',
            'members_can_self_assign',
            'content_alignment',
            'enabled_fields', 'required_fields', 'field_labels', 'is_active',
            'lead_capture_config',
            'virtual_background_config',
            'config_version',
            'created_at', 'updated_at'
        ]
        read_only_fields = ['id', 'workspace', 'created_at', 'updated_at', 'config_version']


_RESERVED_PUBLIC_SLUGS = frozenset({"scan", "leads", "lead-capture", "lead"})


class BusinessCardSerializer(serializers.ModelSerializer):
    """Serializer for BusinessCard model."""
    invited_email = serializers.EmailField(required=False, allow_null=True)
    template = serializers.PrimaryKeyRelatedField(queryset=BusinessCardTemplate.objects.all(), required=False, allow_null=True)
    public_url = serializers.SerializerMethodField(read_only=True)

    class Meta:
        model = BusinessCard
        fields = [
            'id',
            'user',
            'public_slug',
            'public_url',
            'full_name',
            'card_title',
            'designation',
            'company_name',
            'company_logo',
            'phone_country_code',
            'phone_number',
            'work_email',
            'website',
            'address',
            'location',
            'bio',
            'social_links',
            'card_avatar_url',
            'layout_id',
            'template',
            'colors',
            'lead_capture_config',
            'qr_design',
            'design',
            'image_url',
            'workspace',
            'invited_email',
            'template_config_version',
            'is_default',
            'created_at',
            'updated_at',
        ]
        read_only_fields = [
            'id', 'user', 'workspace', 'created_at', 'updated_at',
            'template_config_version', 'public_url',
        ]
        extra_kwargs = {
            'full_name': {'required': False, 'allow_blank': True},
            'work_email': {'required': False, 'allow_blank': True},
            'website': {'required': False, 'allow_blank': True, 'allow_null': True},
            'company_logo': {'required': False, 'allow_blank': True, 'allow_null': True},
            'card_avatar_url': {'required': False, 'allow_blank': True, 'allow_null': True},
        }
        validators = []  # Disable DRF uniqueness validation and rely on database

    def validate_public_slug(self, value):
        if value is None or (isinstance(value, str) and not value.strip()):
            return None
        v = value.strip().lower()
        if len(v) < 3:
            raise serializers.ValidationError("Slug must be at least 3 characters.")
        if len(v) > 80:
            raise serializers.ValidationError("Slug is too long.")
        if v in _RESERVED_PUBLIC_SLUGS:
            raise serializers.ValidationError("This slug is reserved.")
        return v

    def get_public_url(self, instance):
        from apps.workspaces.services.public_origin import get_workspace_public_origin

        base = get_workspace_public_origin(instance.workspace).rstrip("/")
        if not base:
            return None
        if getattr(instance, "public_slug", None):
            return f"{base}/bc/{instance.public_slug}"
        return f"{base}/bc/{instance.id}"

    def _card_public_identifier(self, instance) -> str:
        slug = getattr(instance, "public_slug", None)
        if slug and str(slug).strip():
            return str(slug).strip()
        return str(instance.id)

    def _image_url_for_response(self, instance, raw_url, asset_key: str):
        if not raw_url or not str(raw_url).strip():
            return None
        cleaned = str(raw_url).strip().split("?")[0]
        from ..services.public_card_media import (
            is_our_s3_url,
            public_image_field_url,
        )

        if not is_our_s3_url(cleaned):
            return cleaned
        if self.context.get("use_public_media_proxy"):
            return public_image_field_url(
                self.context.get("request"),
                self._card_public_identifier(instance),
                asset_key,
                cleaned,
            )
        from ..services.business_card_image_service import business_card_image_service

        return business_card_image_service.get_presigned_image_url(cleaned)

    def to_representation(self, instance):
        representation = super().to_representation(instance)

        tpl_obj = getattr(instance, "template", None)
        if tpl_obj is None and instance.template_id:
            tpl_obj = BusinessCardTemplate.objects.filter(pk=instance.template_id).only(
                "content_alignment",
                "lead_capture_config",
                "config_version",
                "banner_image_url",
                "sample_company_logo_url",
                "sample_badge_logo_url",
                "common_social_links",
            ).first()

        # company_logo: card override > template cover logo > workspace logo
        logo = representation.get("company_logo")
        if not logo or not str(logo).strip():
            if tpl_obj is not None:
                sample_c = getattr(tpl_obj, "sample_company_logo_url", None)
                if sample_c and str(sample_c).strip():
                    logo = str(sample_c).strip()
            if (not logo or not str(logo).strip()) and instance.workspace and instance.workspace.logo:
                logo = instance.workspace.logo.preview_url
        representation["company_logo"] = logo or None
        if representation.get("company_logo"):
            representation["company_logo"] = self._image_url_for_response(
                instance, representation["company_logo"], "company_logo"
            )

        representation["company_badge_logo"] = None
        if tpl_obj is not None:
            sample_b = getattr(tpl_obj, "sample_badge_logo_url", None)
            if sample_b and str(sample_b).strip():
                representation["company_badge_logo"] = self._image_url_for_response(
                    instance, str(sample_b).strip(), "company_badge"
                )
        # Effective avatar for UI / templates (override + profile + fallback)
        avatar = resolve_business_card_avatar_url(instance, tpl_obj)

        representation["avatar_url"] = self._image_url_for_response(
            instance, avatar, "avatar"
        )
        representation["user_profile_avatar_url"] = user_profile_avatar_url_for_business_card(instance)
        if representation.get("user_profile_avatar_url"):
            representation["user_profile_avatar_url"] = self._image_url_for_response(
                instance,
                representation["user_profile_avatar_url"],
                "profile_avatar",
            )
        if representation.get("card_avatar_url"):
            representation["card_avatar_url"] = self._image_url_for_response(
                instance, representation["card_avatar_url"], "card_avatar"
            )
        # Add user_name for listing (owner/creator display)
        if instance.user:
            representation['user_name'] = instance.user.name
        elif instance.invited_email:
            representation['user_name'] = instance.invited_email
        else:
            representation['user_name'] = representation.get('full_name', '')
        # Replace S3 image_url with a fetchable URL (proxy on public API, presigned otherwise).
        if representation.get('image_url'):
            representation['image_url'] = self._image_url_for_response(
                instance, representation['image_url'], "image"
            )
        # True when the linked template's design/fields changed after this card was last synced.
        template_config_outdated = False
        if instance.template_id:
            if tpl_obj is not None:
                tpl_version = getattr(tpl_obj, "config_version", None)
            else:
                tpl_version = BusinessCardTemplate.objects.filter(
                    pk=instance.template_id,
                ).values_list("config_version", flat=True).first()
            if tpl_version is not None and tpl_version > instance.template_config_version:
                template_config_outdated = True
        representation["template_config_outdated"] = template_config_outdated

        representation["content_alignment"] = (
            getattr(tpl_obj, "content_alignment", None) or "center"
        )
        representation["banner_image_url"] = None
        card_colors = representation.get("colors") if isinstance(representation.get("colors"), dict) else {}
        card_banner = str(card_colors.get("_banner_url") or "").strip()
        banner_raw = card_banner or (
            getattr(tpl_obj, "banner_image_url", None) if tpl_obj else None
        )
        if banner_raw and str(banner_raw).strip():
            representation["banner_image_url"] = self._image_url_for_response(
                instance, str(banner_raw).strip(), "banner"
            )
        representation["lead_capture"] = merge_lead_capture_config(tpl_obj, instance)
        workspace = getattr(instance, "workspace", None)
        # Same resolution as the rest of the app (metadata wins; a bare schema-default
        # "individual" column is a legacy workspace → team). Reading the raw column
        # showed Events cards with Olai branding on the public page.
        from apps.billing.services.subscription_access import workspace_plan_segment

        representation["plan_segment"] = (
            workspace_plan_segment(workspace) if workspace is not None else ""
        )
        # Merge template common_social_links with per-card social_links (dedupe by URL).
        # Cards store member-specific rows; workspace-wide links live on the template.
        if tpl_obj and getattr(tpl_obj, "common_social_links", None):
            links = list(representation.get("social_links") or [])
            seen = {
                str(x.get("url", "")).strip().lower()
                for x in links
                if isinstance(x, dict) and x.get("url")
            }
            for link in tpl_obj.common_social_links or []:
                if not isinstance(link, dict) or not link.get("url"):
                    continue
                key = str(link["url"]).strip().lower()
                if key and key not in seen:
                    links.append(
                        {"type": link.get("type", "website"), "url": link["url"]}
                    )
                    seen.add(key)
            representation["social_links"] = links
        return representation

    def validate_design(self, value):
        if value in (None, ""):
            return {}
        if not isinstance(value, dict):
            raise serializers.ValidationError("Design must be an object.")
        if value and not isinstance(value.get("layers"), list):
            raise serializers.ValidationError("Design needs a list of layers.")
        if len(json.dumps(value)) > 1_000_000:
            raise serializers.ValidationError("Design is too large (max 1 MB).")
        return value

    def validate_lead_capture_config(self, value):
        """
        Pana Olai: the lead capture form is Starter and up.

        Only blocks turning it on. A card that already has it on can still be
        saved, so existing Free users are not locked out of editing.
        """
        if not isinstance(value, dict) or value.get("enabled") is not True:
            return value
        instance = self.instance if isinstance(self.instance, BusinessCard) else None
        if instance is not None and (instance.lead_capture_config or {}).get("enabled") is True:
            return value
        workspace = getattr(instance, "workspace", None) if instance is not None else None
        if workspace is None:
            request = self.context.get("request")
            parser_ctx = getattr(request, "parser_context", None) or {}
            workspace = (parser_ctx.get("kwargs") or {}).get("workspace_id")
        if not workspace:
            return value
        from apps.billing.entitlements.olai import olai_feature_gate_error

        plan_error = olai_feature_gate_error(workspace, "lead_capture_form")
        if plan_error is not None:
            raise serializers.ValidationError(plan_error.message)
        return value

    def validate_card_avatar_url(self, value):
        if value is None or (isinstance(value, str) and not str(value).strip()):
            return None
        return str(value).strip()

    def validate_work_email(self, value):
        """Validate work email format when provided."""
        if value is None or not str(value).strip():
            return ""
        from django.core.validators import validate_email
        from django.core.exceptions import ValidationError
        try:
            validate_email(value)
        except ValidationError:
            raise serializers.ValidationError("Please enter a valid email address.")
        return value

    def validate_website(self, value):
        """Validate website URL format when provided."""
        if not value or not str(value).strip():
            return ""
        from django.core.validators import URLValidator
        from django.core.exceptions import ValidationError
        val = URLValidator()
        url = str(value).strip()
        if not url.startswith(('http://', 'https://')):
            url = 'https://' + url
        try:
            val(url)
        except ValidationError:
            raise serializers.ValidationError("Please enter a valid URL.")
        return url

    def create(self, validated_data):
        if validated_data.get("is_default"):
            self._clear_other_defaults(
                validated_data.get("user"),
                validated_data.get("workspace"),
            )
        instance = super().create(validated_data)
        self._sync_template_config_version_if_matching(instance)
        return instance

    def update(self, instance, validated_data):
        # Ownership fields are set only via serializer.save(user=..., workspace=...) in views.
        validated_data.pop("user", None)
        validated_data.pop("workspace", None)
        if validated_data.get("is_default", instance.is_default):
            self._clear_other_defaults(instance.user_id, instance.workspace_id, exclude_pk=instance.pk)
        instance = super().update(instance, validated_data)
        self._sync_template_config_version_if_matching(instance)
        return instance

    def _clear_other_defaults(self, user, workspace, exclude_pk=None):
        user_id = getattr(user, "pk", user)
        workspace_id = getattr(workspace, "pk", workspace)
        if not user_id:
            return
        qs = BusinessCard.objects.filter(
            user_id=user_id,
            workspace_id=workspace_id,
            is_default=True,
        )
        if exclude_pk:
            qs = qs.exclude(pk=exclude_pk)
        qs.update(is_default=False)

    def _sync_template_config_version_if_matching(self, instance):
        """
        Mark the card as synced with its template only when stored layout/colors match
        the template's current snapshot. Avoids clearing the stale flag when batch
        payloads always include layout_id/colors but values still reflect an old design.
        """
        if not instance.template_id:
            return
        tpl = BusinessCardTemplate.objects.filter(pk=instance.template_id).only(
            'layout_id', 'colors', 'config_version'
        ).first()
        if not tpl:
            return
        if instance.layout_id != tpl.layout_id:
            return
        if (instance.colors or {}) != (tpl.colors or {}):
            return
        BusinessCard.objects.filter(pk=instance.pk).update(
            template_config_version=tpl.config_version
        )
        instance.template_config_version = tpl.config_version

    def validate_social_links(self, value):
        """Validate social links format."""
        if not isinstance(value, list):
            raise serializers.ValidationError("Social links must be a list.")
        
        for link in value:
            if not isinstance(link, dict):
                raise serializers.ValidationError("Each social link must be an object.")
            if 'type' not in link or 'url' not in link:
                raise serializers.ValidationError("Each social link must have 'type' and 'url' fields.")
        
        return value

    def validate(self, attrs):
        attrs = super().validate(attrs)
        self._validate_phone_number_by_country(attrs)
        return attrs
    
    def _validate_phone_number_by_country(self, attrs):
        phone = attrs.get(
            "phone_number",
            getattr(self.instance, "phone_number", "")
        )

        country = attrs.get(
            "phone_country_code",
            getattr(self.instance, "phone_country_code", "")
        )

        digits = "".join(filter(str.isdigit, str(phone)))

        PHONE_RULES = {
            "+1": (10, 10),
            "+44": (10, 11),
            "+91": (10, 10),
            "+61": (9, 9),
            "+81": (10, 11),
            "+86": (11, 11),
            "+33": (9, 9),
            "+49": (10, 11),
            "+55": (10, 11),
            "+971": (9, 9),
        }

        min_len, max_len = PHONE_RULES.get(country, (10, 15))

        if phone and not (min_len <= len(digits) <= max_len):
            if min_len == max_len:
                raise serializers.ValidationError({
                    "phone_number": f"Phone number must contain exactly {min_len} digits."
                })
            else:
                raise serializers.ValidationError({
                    "phone_number": f"Phone number must contain between {min_len} and {max_len} digits."
                })

        return attrs

def get_user_workspace_card(user):
    """Get business card for user in their active workspace."""
    from apps.workspaces.models import WorkspaceMembership
    
    active_membership = WorkspaceMembership.objects.filter(
        user=user, 
        is_active=True
    ).first()
    
    if not active_membership:
        return None
        
    return BusinessCard.objects.filter(
        user=user, 
        workspace=active_membership.workspace
    ).first()


@api_view(['GET', 'POST', 'PUT', 'PATCH'])
@permission_classes([IsAuthenticated])
def business_card_view(request):
    """
    Handle business card operations.
    Scoped to the user's active workspace.
    """
    from apps.workspaces.models import WorkspaceMembership
    
    active_membership = WorkspaceMembership.objects.filter(
        user=request.user, 
        is_active=True
    ).first()
    
    if not active_membership:
        return Response(
            {'detail': 'Active workspace membership not found.'},
            status=status.HTTP_400_BAD_REQUEST
        )
    
    workspace = active_membership.workspace
    
    if request.method == 'GET':
        business_card = BusinessCard.objects.filter(
            user=request.user, 
            workspace=workspace
        ).first()
        
        # If no card in this workspace, check for an unassigned card (onboarding)
        if not business_card:
            unassigned_card = BusinessCard.objects.filter(
                user=request.user, 
                workspace__isnull=True
            ).first()
            if unassigned_card:
                # Auto-link it to the current workspace
                unassigned_card.workspace = workspace
                unassigned_card.save()
                business_card = unassigned_card

        if business_card:
            serializer = BusinessCardSerializer(business_card)
            return Response(serializer.data, status=status.HTTP_200_OK)
        return Response(
            {'detail': 'Business card not found.'},
            status=status.HTTP_404_NOT_FOUND
        )
    
    elif request.method == 'POST':
        from apps.billing.entitlements import PlanGateError, assert_digital_cards

        # Each save without an id creates another card. Updates go through PATCH
        # on this endpoint (first card) or the workspace card detail route.
        data = _mutable_request_data(request)
        image_base64 = data.pop('image_base64', None)
        requested_workspace_id = data.pop('workspace_id', None)
        if requested_workspace_id:
            chosen = WorkspaceMembership.objects.filter(
                user=request.user,
                workspace_id=requested_workspace_id,
                is_active=True,
            ).select_related('workspace').first()
            if not chosen:
                return Response(
                    {'detail': 'Access denied.'},
                    status=status.HTTP_403_FORBIDDEN,
                )
            workspace = chosen.workspace
        if not str(data.get('work_email') or '').strip():
            data['work_email'] = getattr(request.user, 'email', '') or ''

        try:
            assert_digital_cards(workspace, delta=1)
        except PlanGateError as exc:
            return Response(exc.to_dict(), status=status.HTTP_403_FORBIDDEN)

        serializer = BusinessCardSerializer(data=data)
        if serializer.is_valid():
            business_card = serializer.save(user=request.user, workspace=workspace)
            
            # Generate and upload image if provided
            if image_base64:
                try:
                    from ..services.business_card_image_service import business_card_image_service
                    image_url = business_card_image_service.generate_image_from_base64(
                        image_base64, 
                        str(business_card.id),
                        str(workspace.id),
                    )
                    business_card.image_url = image_url
                    business_card.save(update_fields=['image_url'])
                    BusinessCardImage.objects.update_or_create(
                    business_card=business_card,
                       defaults={
                         "workspace": workspace,
                         "user": business_card.user,
                         "image_url": image_url,
                      }
                    )
                except Exception as e:
                    # Log error but don't fail the card creation
                    logger.warning("Failed to generate business card image: %s", str(e))
            
            return Response(BusinessCardSerializer(business_card).data, status=status.HTTP_201_CREATED)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
    
    elif request.method in ['PUT', 'PATCH']:
        business_card = BusinessCard.objects.filter(
            user=request.user, 
            workspace=workspace
        ).first()
        
        if not business_card:
            return Response(
                {'detail': 'Business card not found. Use POST to create.'},
                status=status.HTTP_404_NOT_FOUND
            )
        
        data = _mutable_request_data(request)
        image_base64 = data.pop('image_base64', None)
        old_image_url = business_card.image_url
        if 'work_email' in data and not str(data.get('work_email') or '').strip():
            data['work_email'] = getattr(request.user, 'email', '') or business_card.work_email or ''

        partial = request.method == 'PATCH'
        serializer = BusinessCardSerializer(
            business_card,
            data=data,
            partial=partial
        )
        
        if serializer.is_valid():
            business_card = serializer.save(user=request.user, workspace=workspace)
            
            # Generate and upload new image if provided
            if image_base64:
                try:
                    from ..services.business_card_image_service import business_card_image_service
                    
                    # Delete old image
                    if old_image_url:
                        business_card_image_service.delete_image(old_image_url)
                    
                    # Upload new image
                    image_url = business_card_image_service.generate_image_from_base64(
                        image_base64, 
                        str(business_card.id),
                        str(workspace.id),
                    )
                    business_card.image_url = image_url
                    business_card.save(update_fields=['image_url'])
                except Exception as e:
                    logger.warning("Failed to generate business card image: %s", str(e))
            
            return Response(BusinessCardSerializer(business_card).data, status=status.HTTP_200_OK)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


@api_view(['DELETE'])
@permission_classes([IsAuthenticated])
def business_card_delete(request):
    """Delete user's business card in their active workspace."""
    from apps.workspaces.models import WorkspaceMembership
    
    active_membership = WorkspaceMembership.objects.filter(
        user=request.user, 
        is_active=True
    ).first()
    
    if not active_membership:
        return Response(
            {'detail': 'Active workspace membership not found.'},
            status=status.HTTP_400_BAD_REQUEST
        )

    try:
        business_card = BusinessCard.objects.get(
            user=request.user, 
            workspace=active_membership.workspace
        )
        
        # Delete associated images from S3 before removing DB record
        try:
            from ..services.business_card_image_service import business_card_image_service
            business_card_image_service.delete_all_card_images(
                str(business_card.id),
                str(business_card.workspace_id),
                image_url=business_card.image_url,
            )
        except Exception as e:
            logger.warning("Failed to delete business card images: %s", str(e))
        
        business_card.delete()
        return Response(
            {'detail': 'Business card deleted successfully.'},
            status=status.HTTP_200_OK
        )
    except BusinessCard.DoesNotExist:
        return Response(
            {'detail': 'Business card not found.'},
            status=status.HTTP_404_NOT_FOUND
        )


@api_view(['GET', 'POST', 'DELETE'])
@permission_classes([IsAuthenticated])
def batch_workspace_cards_view(request, workspace_id):
    """
    Handle batch business card operations for a workspace.
    
    GET: List all business cards in the workspace
    POST: Create cards for multiple users/emails
    DELETE: Delete cards for multiple users/emails
    """
    from apps.workspaces.models import WorkspaceMembership, Workspace
    
    # Check membership and role
    membership = WorkspaceMembership.objects.filter(
        workspace_id=workspace_id,
        user=request.user,
        is_active=True
    ).first()
    
    if not membership:
        return Response({'detail': 'Not a member of this workspace.'}, status=status.HTTP_403_FORBIDDEN)
        
    is_admin = membership.role == 'admin'
    
    try:
        workspace = Workspace.objects.get(id=workspace_id)
    except Workspace.DoesNotExist:
        return Response({'detail': 'Workspace not found.'}, status=status.HTTP_404_NOT_FOUND)

    if request.method == 'GET':
        # Accounts from before cards were created at sign-up get theirs on first visit.
        from apps.users.services.default_business_card import ensure_team_member_business_card

        ensure_team_member_business_card(request.user, workspace)

        # Admin sees all, member sees only their own
        if is_admin:
            cards = BusinessCard.objects.filter(workspace=workspace).select_related(
                'user', 'template'
            )
        else:
            cards = BusinessCard.objects.filter(
                workspace=workspace, user=request.user
            ).select_related('user', 'template')

        serializer = BusinessCardSerializer(cards, many=True)
        return Response(serializer.data)

    # POST and DELETE require admin (or special case for single self card delete? usually admin for batch)
    if not is_admin:
        return Response(
            {'detail': 'Only workspace administrators can perform batch operations on business cards.'},
            status=status.HTTP_403_FORBIDDEN
        )
        
    if request.method == 'POST':
        from apps.billing.entitlements import PlanGateError, assert_digital_cards

        # items: list of {user_id: string, email: string}
        items = request.data.get('items', [])
        if not items:
            return Response({'detail': 'No items provided.'}, status=status.HTTP_400_BAD_REQUEST)

        try:
            assert_digital_cards(workspace, delta=len(items))
        except PlanGateError as exc:
            return Response(exc.to_dict(), status=status.HTTP_403_FORBIDDEN)
            
        created_cards = []
        errors = []
        
        def _text_field(v, default=''):
            """JSON null must not become Python None for non-nullable CharField/EmailField."""
            if v is None:
                return default
            return v

        def _json_field(v, default):
            if v is None:
                return default
            return v

        for item in items:
            user_id = item.get('user_id') or item.get('user')
            email = item.get('work_email') or item.get('email') or ''

            if not user_id and not email:
                errors.append(
                    {
                        'item': item,
                        'errors': {
                            'detail': 'Missing team member (user) or email for this row.',
                        },
                    }
                )
                continue

            # Prepare data from item, excluding protected fields
            card_data = {
                'company_name': _text_field(item.get('company_name'), '') or workspace.name,
                'full_name': _text_field(item.get('full_name'), ''),
                'card_title': _text_field(item.get('card_title'), ''),
                'designation': _text_field(item.get('designation'), ''),
                'location': _text_field(item.get('location'), ''),
                'bio': _text_field(item.get('bio'), ''),
                'work_email': email or '',
                'phone_number': _text_field(item.get('phone_number'), ''),
                'phone_country_code': _text_field(item.get('phone_country_code'), ''),
                'website': _text_field(item.get('website'), ''),
                'address': _text_field(item.get('address'), ''),
                'social_links': _json_field(item.get('social_links'), []),
                'card_avatar_url': item.get('card_avatar_url'),
                'layout_id': _text_field(item.get('layout_id'), ''),
                'template': item.get('template'),
                'colors': _json_field(item.get('colors'), {}),
                'lead_capture_config': _json_field(item.get('lead_capture_config'), {}),
                'qr_design': _json_field(item.get('qr_design'), {}),
                'image_url': item.get('image_url'),
            }
            
            # If user exists, pull missing info from their profile
            user_obj = None
            if user_id:
                try:
                    user_obj = User.objects.get(id=user_id)
                    if not card_data['full_name']:
                        card_data['full_name'] = user_obj.name
                    if not card_data['work_email']:
                        card_data['work_email'] = user_obj.email
                    
                    if not card_data['designation']:
                        membership = WorkspaceMembership.objects.filter(user=user_obj, workspace=workspace).first()
                        if membership:
                            card_data['designation'] = membership.role.replace('_', ' ').title()
                except User.DoesNotExist:
                    pass
            elif email and not card_data['full_name']:
                card_data['full_name'] = email.split('@')[0].title()
                card_data['invited_email'] = email

            # Extract image data if provided
            image_base64 = item.get('image_base64')
            new_image_url = item.get('image_url')

            serializer = BusinessCardSerializer(data=card_data)
            if serializer.is_valid():
                save_kwargs = {"workspace": workspace}
                if user_obj is not None:
                    save_kwargs["user"] = user_obj
                business_card = serializer.save(**save_kwargs)
                business_card.refresh_from_db()
                old_image_url = None

                # 1. Handle browser-side upload (new approach)
                if new_image_url and old_image_url and new_image_url != old_image_url:
                    try:
                        from ..services.business_card_image_service import business_card_image_service
                        business_card_image_service.delete_image(old_image_url)
                    except Exception as e:
                        logger.warning("Failed to delete old business card image in batch: %s", str(e))

                # 2. Handle legacy base64 upload (fallback)
                if image_base64:
                    try:
                        from ..services.business_card_image_service import business_card_image_service
                        # Delete old image if updating
                        if old_image_url:
                            business_card_image_service.delete_image(old_image_url)
                            
                        image_url = business_card_image_service.generate_image_from_base64(
                            image_base64, 
                            str(business_card.id),
                            str(workspace_id),
                        )
                        business_card.image_url = image_url
                        business_card.save(update_fields=['image_url'])

                        BusinessCardImage.objects.update_or_create(
                            business_card=business_card,
                            defaults={
                                "workspace": workspace,
                                "user": business_card.user,
                                "image_url": image_url,
                            }
                        )   

                    except Exception as e:
                        logger.warning("Failed to generate business card image from base64 in batch: %s", str(e))

                # 3. Auto-generate/regenerate image when no image provided (create or edit)
                elif not new_image_url and not image_base64:
                    try:
                        from ..services.business_card_image_service import business_card_image_service
                        from django.conf import settings

                        render_data = {
                            'full_name': business_card.full_name,
                            'card_title': business_card.card_title or '',
                            'designation': business_card.designation,
                            'company_name': business_card.company_name,
                            'location': business_card.location or '',
                            'bio': business_card.bio or '',
                            'work_email': business_card.work_email,
                            'phone_number': business_card.phone_number,
                            'phone_country_code': business_card.phone_country_code or '',
                            'website': business_card.website or '',
                            'address': business_card.address or '',
                            'social_links': business_card.social_links or [],
                            'avatar_url': resolve_business_card_avatar_url(business_card),
                            'company_logo': business_card.company_logo or (workspace.logo.preview_url if workspace.logo else None),
                            'content_alignment': 'center',
                        }
                        layout_id = item.get('layout_id') or (business_card.layout_id if business_card.layout_id else 'template-13')
                        colors = item.get('colors') or (business_card.colors if business_card.colors else None)
                        banner_url = None
                        if business_card.template_id:
                            tpl_row = BusinessCardTemplate.objects.filter(
                                pk=business_card.template_id,
                            ).only(
                                'banner_image_url', 'layout_id', 'colors', 'content_alignment',
                            ).first()
                            if tpl_row:
                                banner_url = tpl_row.banner_image_url
                                if not layout_id:
                                    layout_id = tpl_row.layout_id or 'template-13'
                                if not colors and tpl_row.colors:
                                    colors = tpl_row.colors
                                render_data['content_alignment'] = (
                                    tpl_row.content_alignment or 'center'
                                )

                        image_url = business_card_image_service.generate_image_from_template(
                            card_data=render_data,
                            card_id=str(business_card.id),
                            layout_id=layout_id,
                            colors=colors,
                            banner_image_url=banner_url,
                            app_domain=None,
                            workspace_id=str(workspace_id),
                        )
                        if old_image_url:
                            business_card_image_service.delete_image(old_image_url)
                        business_card.image_url = image_url
                        business_card.save(update_fields=['image_url'])
                    except Exception as e:
                        logger.warning("Failed to auto-generate business card image: %s", str(e))
                
                created_cards.append(BusinessCardSerializer(business_card).data)
            else:
                errors.append({'item': item, 'errors': serializer.errors})
                
        return Response({
            'created': created_cards,
            'errors': errors
        }, status=status.HTTP_201_CREATED)

    elif request.method == 'DELETE':
        # Batch delete
        card_ids = request.data.get('ids', [])
        if not card_ids:
            return Response({'detail': 'No IDs provided.'}, status=status.HTTP_400_BAD_REQUEST)
            
        # Delete associated images from S3 first (fetch cards to get image_url)
        try:
            from ..services.business_card_image_service import business_card_image_service
            cards_to_delete = BusinessCard.objects.filter(id__in=card_ids, workspace=workspace)
            for card in cards_to_delete:
                business_card_image_service.delete_all_card_images(
                    str(card.id), str(workspace_id), image_url=card.image_url
                )
        except Exception as e:
            logger.warning("Failed to delete business card images in batch: %s", str(e))
            
        deleted_count, _ = BusinessCard.objects.filter(id__in=card_ids, workspace=workspace).delete()
        return Response({'deleted_count': deleted_count}, status=status.HTTP_200_OK)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def apply_workspace_template_view(request, workspace_id):
    """
    Popl-style: apply a workspace template to selected members, a team, or the whole workspace.

    Body:
        template_id (uuid, required)
        scope: "users" | "team" | "workspace"
        user_ids: [uuid, ...] when scope=users
        team_id: uuid when scope=team
        create_missing: bool (default True) — create cards for members who do not have one
    """
    from apps.workspaces.models import WorkspaceMembership, Workspace
    from apps.users.services.apply_workspace_template import (
        apply_template_to_user,
        resolve_target_user_ids,
    )

    membership = WorkspaceMembership.objects.filter(
        workspace_id=workspace_id,
        user=request.user,
        is_active=True,
    ).first()
    if not membership:
        return Response(
            {"detail": "Not a member of this workspace."},
            status=status.HTTP_403_FORBIDDEN,
        )
    if membership.role not in ("admin", "event_manager"):
        return Response(
            {"detail": "Only admins and event managers can assign templates."},
            status=status.HTTP_403_FORBIDDEN,
        )

    try:
        workspace = Workspace.objects.get(id=workspace_id)
    except Workspace.DoesNotExist:
        return Response(
            {"detail": "Workspace not found."},
            status=status.HTTP_404_NOT_FOUND,
        )

    template_id = request.data.get("template_id")
    scope = (request.data.get("scope") or "").strip().lower()
    if not template_id or not scope:
        return Response(
            {"detail": "template_id and scope are required."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    try:
        template = BusinessCardTemplate.objects.get(
            id=template_id, workspace_id=workspace_id
        )
    except BusinessCardTemplate.DoesNotExist:
        return Response(
            {"detail": "Template not found in this workspace."},
            status=status.HTTP_404_NOT_FOUND,
        )

    user_ids = request.data.get("user_ids")
    team_id = request.data.get("team_id")
    create_missing = request.data.get("create_missing", True)
    if isinstance(create_missing, str):
        create_missing = create_missing.lower() in ("1", "true", "yes")

    resolved, err = resolve_target_user_ids(
        workspace_id=workspace_id,
        scope=scope,
        user_ids=user_ids if isinstance(user_ids, list) else None,
        team_id=str(team_id) if team_id else None,
    )
    if err:
        return Response({"detail": err}, status=status.HTTP_400_BAD_REQUEST)
    if not resolved:
        return Response(
            {"updated": 0, "created": 0, "skipped": 0, "errors": []},
            status=status.HTTP_200_OK,
        )

    created = 0
    updated = 0
    skipped = 0
    errors = []

    for uid in resolved:
        try:
            user = User.objects.get(id=uid)
        except User.DoesNotExist:
            errors.append({"user_id": str(uid), "error": "User not found"})
            continue
        try:
            status_word, _card = apply_template_to_user(
                workspace=workspace,
                template=template,
                user=user,
                create_missing=create_missing,
            )
            if status_word == "created":
                created += 1
            elif status_word == "updated":
                updated += 1
            else:
                skipped += 1
        except Exception as e:
            logger.exception("apply_template_to_user failed for %s", uid)
            errors.append({"user_id": str(uid), "error": str(e)})

    return Response(
        {
            "updated": updated,
            "created": created,
            "skipped": skipped,
            "errors": errors,
            "template_id": str(template.id),
        },
        status=status.HTTP_200_OK,
    )


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def list_workspace_members_cards_status_view(request, workspace_id):
    """
    List workspace members along with their business card status.
    """
    from apps.workspaces.models import WorkspaceMembership
    
    # Check membership
    if not WorkspaceMembership.objects.filter(workspace_id=workspace_id, user=request.user, is_active=True).exists():
        return Response({'error': 'Access denied.'}, status=status.HTTP_403_FORBIDDEN)
        
    members = WorkspaceMembership.objects.filter(workspace_id=workspace_id).select_related('user')
    
    # Get all cards in workspace for lookup
    cards = BusinessCard.objects.filter(workspace_id=workspace_id)
    card_map_user = {c.user_id: c.id for c in cards if c.user_id}
    card_map_email = {c.invited_email: c.id for c in cards if c.invited_email}
    
    results = []
    for member in members:
        card_id = None
        if member.user_id:
            card_id = card_map_user.get(member.user_id)
        if not card_id and member.invited_email:
            card_id = card_map_email.get(member.invited_email)
            
        results.append({
            'membership_id': member.id,
            'user_id': member.user_id,
            'user_name': member.display_name,
            'user_email': member.display_email,
            'role': member.role,
            'is_pending': member.is_pending,
            'business_card_id': card_id,
            'has_card': card_id is not None
        })
        
    return Response(results)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def business_card_image_download_view(request, workspace_id, card_id):
    """
    Stream the generated card PNG with Content-Disposition: attachment so browsers
    save the file instead of navigating away (cross-origin S3 links cannot do that reliably).
    """
    from apps.workspaces.models import WorkspaceMembership

    membership = WorkspaceMembership.objects.filter(
        workspace_id=workspace_id, user=request.user, is_active=True
    ).first()
    if not membership:
        return Response({"error": "Access denied."}, status=status.HTTP_403_FORBIDDEN)

    try:
        business_card = BusinessCard.objects.get(id=card_id, workspace_id=workspace_id)
    except BusinessCard.DoesNotExist:
        return Response(
            {"detail": "Business card not found."},
            status=status.HTTP_404_NOT_FOUND,
        )

    is_admin = membership.role == "admin"
    is_owner = business_card.user == request.user
    if not is_admin and not is_owner:
        return Response(
            {"detail": "You do not have permission to manage this business card."},
            status=status.HTTP_403_FORBIDDEN,
        )

    raw_url = business_card.image_url
    if not raw_url or not str(raw_url).strip():
        return Response(
            {"detail": "No generated card image yet."},
            status=status.HTTP_404_NOT_FOUND,
        )

    from ..services.business_card_image_service import business_card_image_service

    fetch_url = business_card_image_service.get_presigned_image_url(
        str(raw_url).strip()
    )
    try:
        r = requests.get(fetch_url, timeout=60)
        r.raise_for_status()
    except Exception as e:
        logger.warning("business_card_image_download: fetch failed: %s", e)
        return Response(
            {"detail": "Could not fetch card image."},
            status=status.HTTP_502_BAD_GATEWAY,
        )

    base = (
        re.sub(r"[^\w\s.-]", "", (business_card.full_name or "card").strip()).strip()
        or "card"
    )
    fname = get_valid_filename(f"business-card-{base}.png") or "business-card.png"

    resp = HttpResponse(
        r.content,
        content_type=r.headers.get("Content-Type") or "image/png",
    )
    resp["Content-Disposition"] = f'attachment; filename="{fname}"'
    return resp


@api_view(['GET', 'PATCH', 'DELETE'])
@permission_classes([IsAuthenticated])
def business_card_detail_view(request, workspace_id, card_id):
    """
    Handle individual business card by ID.
    """
    from apps.workspaces.models import WorkspaceMembership
    
    # Check membership
    membership = WorkspaceMembership.objects.filter(workspace_id=workspace_id, user=request.user, is_active=True).first()
    if not membership:
        return Response({'error': 'Access denied.'}, status=status.HTTP_403_FORBIDDEN)
        
    try:
        business_card = BusinessCard.objects.select_related('template').get(
            id=card_id, workspace_id=workspace_id
        )
    except BusinessCard.DoesNotExist:
        return Response({ 'detail': 'Business card not found.' }, status=status.HTTP_404_NOT_FOUND)
        
    # Permission check: admin can do anything, member can only manage their own
    is_admin = membership.role == 'admin'
    is_owner = business_card.user == request.user
    
    if not is_admin and not is_owner:
        return Response({ 'detail': 'You do not have permission to manage this business card.' }, status=status.HTTP_403_FORBIDDEN)
    
    if request.method == 'GET':
        serializer = BusinessCardSerializer(business_card)
        return Response(serializer.data)
        
    elif request.method == 'PATCH':
        old_image_url = business_card.image_url
        new_image_url = request.data.get('image_url')

        # Non-admins may only switch to templates with members_can_self_assign
        if not is_admin and "template" in request.data:
            tid = request.data.get("template")
            if tid:
                try:
                    tpl_chk = BusinessCardTemplate.objects.get(
                        pk=tid, workspace_id=workspace_id
                    )
                except BusinessCardTemplate.DoesNotExist:
                    return Response(
                        {"template": ["Template not found."]},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                if not tpl_chk.members_can_self_assign:
                    return Response(
                        {
                            "detail": "You can only switch to templates your workspace allows for self-service."
                        },
                        status=status.HTTP_403_FORBIDDEN,
                    )
        
        # Extract legacy image_base64 if provided
        image_base64 = request.data.pop('image_base64', None)
        
        serializer = BusinessCardSerializer(business_card, data=request.data, partial=True)
        if serializer.is_valid():
            save_kwargs = {}
            if not is_admin:
                save_kwargs["user"] = request.user
            business_card = serializer.save(**save_kwargs)
            # Reload FKs (especially template) so image regen uses the new template’s
            # banner/layout snapshot — select_related cache can stay stale after template_id changes.
            business_card.refresh_from_db()

            # 1. Handle browser-side upload (new approach)
            # If a new image_url was provided and it's different from the old one, delete the old image
            if new_image_url and old_image_url and new_image_url != old_image_url:
                try:
                    from ..services.business_card_image_service import business_card_image_service
                    business_card_image_service.delete_image(old_image_url)
                except Exception as e:
                    logger.warning("Failed to delete old business card image: %s", str(e))

            # 2. Handle legacy base64 upload (fallback)
            if image_base64:
                try:
                    from ..services.business_card_image_service import business_card_image_service
                    
                    # Delete old image
                    if old_image_url:
                        business_card_image_service.delete_image(old_image_url)
                    
                    # Upload new image
                    image_url = business_card_image_service.generate_image_from_base64(
                        image_base64, 
                        str(business_card.id),
                        str(workspace_id),
                    )
                    business_card.image_url = image_url
                    business_card.save(update_fields=['image_url'])
                    BusinessCardImage.objects.update_or_create(
                        business_card=business_card,
                            defaults={
                            "workspace": business_card.workspace,
                            "user": business_card.user,
                            "image_url": image_url,
                        }
                    )
                except Exception as e:
                    logger.warning("Failed to generate business card image from base64: %s", str(e))

            # 3. Auto-regenerate image when card details edited but no image provided
            elif not new_image_url:
                try:
                    from ..services.business_card_image_service import business_card_image_service
                    from django.conf import settings

                    render_data = {
                        'full_name': business_card.full_name,
                        'card_title': business_card.card_title or '',
                        'designation': business_card.designation,
                        'company_name': business_card.company_name,
                        'location': business_card.location or '',
                        'bio': business_card.bio or '',
                        'work_email': business_card.work_email,
                        'phone_number': business_card.phone_number,
                        'phone_country_code': business_card.phone_country_code or '',
                        'website': business_card.website or '',
                        'address': business_card.address or '',
                        'social_links': business_card.social_links or [],
                        'avatar_url': resolve_business_card_avatar_url(business_card),
                        'company_logo': business_card.company_logo or (
                            business_card.workspace.logo.preview_url if business_card.workspace and business_card.workspace.logo else None
                        ),
                        'content_alignment': 'center',
                    }
                    layout_id = request.data.get('layout_id') or business_card.layout_id or 'template-13'
                    colors = request.data.get('colors') or business_card.colors
                    banner_url = None
                    # Always load template row by PK so banner/layout/colors match the saved
                    # template FK (avoids stale cached business_card.template after a template switch).
                    if business_card.template_id:
                        tpl_row = BusinessCardTemplate.objects.filter(
                            pk=business_card.template_id,
                        ).only(
                            'banner_image_url', 'layout_id', 'colors', 'content_alignment',
                        ).first()
                        if tpl_row:
                            banner_url = tpl_row.banner_image_url
                            if not layout_id:
                                layout_id = tpl_row.layout_id or 'template-13'
                            if not colors and tpl_row.colors:
                                colors = tpl_row.colors
                            render_data['content_alignment'] = (
                                tpl_row.content_alignment or 'center'
                            )

                    image_url = business_card_image_service.generate_image_from_template(
                        card_data=render_data,
                        card_id=str(business_card.id),
                        layout_id=layout_id,
                        colors=colors,
                        banner_image_url=banner_url,
                        app_domain=None,
                        workspace_id=str(workspace_id),
                    )
                    if old_image_url:
                        business_card_image_service.delete_image(old_image_url)
                    business_card.image_url = image_url
                    business_card.save(update_fields=['image_url'])
                except Exception as e:
                    logger.warning("Failed to auto-regenerate business card image on edit: %s", str(e))
            
            return Response(BusinessCardSerializer(business_card).data)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
        
    elif request.method == 'DELETE':
        # Delete associated images from S3 before removing DB record
        try:
            from ..services.business_card_image_service import business_card_image_service
            business_card_image_service.delete_all_card_images(
                str(business_card.id), str(workspace_id), image_url=business_card.image_url
            )
        except Exception as e:
            logger.warning("Failed to delete business card images: %s", str(e))
        
        business_card.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
def business_card_template_view(request, workspace_id):
    """
    Handle business card template operations for a workspace.
    """
    from apps.workspaces.models import WorkspaceMembership
    
    membership = WorkspaceMembership.objects.filter(
        workspace_id=workspace_id,
        user=request.user,
        is_active=True
    ).first()
    
    if not membership:
        return Response({'detail': 'Not a member of this workspace.'}, status=status.HTTP_403_FORBIDDEN)
        
    if request.method == 'GET':
        from apps.users.services.default_business_card_template import (
            ensure_workspace_default_business_card_template,
        )

        try:
            workspace = Workspace.objects.get(id=workspace_id)
            ensure_workspace_default_business_card_template(workspace)
        except Workspace.DoesNotExist:
            pass

        templates = BusinessCardTemplate.objects.filter(workspace_id=workspace_id)
        serializer = BusinessCardTemplateSerializer(templates, many=True)
        return Response(serializer.data)
        
    elif request.method == 'POST':
        if membership.role != 'admin':
            return Response({'detail': 'Only admins can create templates.'}, status=status.HTTP_403_FORBIDDEN)

        payload = (
            request.data.copy() if hasattr(request.data, 'copy')
            else dict(request.data)
        )
        payload.pop('workspace', None)
        payload.pop('id', None)

        serializer = BusinessCardTemplateSerializer(data=payload)
        if serializer.is_valid():
            instance = serializer.save(workspace_id=workspace_id)
            # New row: allow multiple templates per workspace. If nothing is active
            # yet (e.g. client sent is_active=false), promote this one so the
            # workspace always has a default when possible.
            has_active = BusinessCardTemplate.objects.filter(
                workspace_id=workspace_id,
                is_active=True,
            ).exists()
            if not has_active:
                instance.is_active = True
                instance.save()
            ensure_business_card_for_template_editor(request.user, workspace_id, instance)
            out = BusinessCardTemplateSerializer(instance)
            return Response(out.data, status=status.HTTP_201_CREATED)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


@api_view(['GET', 'PATCH', 'DELETE'])
@permission_classes([IsAuthenticated])
def business_card_template_detail_view(request, workspace_id, template_id):
    """
    Handle individual business card template.
    """
    from apps.workspaces.models import WorkspaceMembership
    
    membership = WorkspaceMembership.objects.filter(
        workspace_id=workspace_id,
        user=request.user,
        is_active=True
    ).first()
    
    if not membership:
        return Response({'detail': 'Not a member of this workspace.'}, status=status.HTTP_403_FORBIDDEN)
        
    try:
        template = BusinessCardTemplate.objects.get(id=template_id, workspace_id=workspace_id)
    except BusinessCardTemplate.DoesNotExist:
        return Response({'detail': 'Template not found.'}, status=status.HTTP_404_NOT_FOUND)
        
    if request.method == 'GET':
        serializer = BusinessCardTemplateSerializer(template)
        return Response(serializer.data)
        
    elif request.method == 'PATCH':
        if membership.role != 'admin':
            return Response({'detail': 'Only admins can update templates.'}, status=status.HTTP_403_FORBIDDEN)
        # Track old images for cleanup when replaced or cleared
        old_banner_url = template.banner_image_url
        old_sample_avatar_url = template.sample_avatar_image_url
        old_sample_company_logo_url = getattr(template, "sample_company_logo_url", None)
        old_sample_badge_logo_url = getattr(template, "sample_badge_logo_url", None)
        old_virtual_background_image_url = getattr(
            template, "virtual_background_image_url", None
        )
        serializer = BusinessCardTemplateSerializer(template, data=request.data, partial=True)
        if serializer.is_valid():
            updated = serializer.save()
            new_banner_url = updated.banner_image_url
            new_sample_avatar_url = updated.sample_avatar_image_url
            new_sample_company_logo_url = getattr(updated, "sample_company_logo_url", None)
            new_sample_badge_logo_url = getattr(updated, "sample_badge_logo_url", None)
            new_virtual_background_image_url = getattr(
                updated, "virtual_background_image_url", None
            )
            # If the banner URL changed (including being cleared), delete the old image from S3
            if old_banner_url and old_banner_url != new_banner_url:
                try:
                    from ..services.business_card_image_service import business_card_image_service
                    business_card_image_service.delete_image(old_banner_url)
                except Exception as e:
                    logger.warning("Failed to delete old banner image for template %s: %s", str(updated.id), str(e))
            if old_sample_avatar_url and old_sample_avatar_url != new_sample_avatar_url:
                try:
                    from ..services.business_card_image_service import business_card_image_service
                    business_card_image_service.delete_image(old_sample_avatar_url)
                except Exception as e:
                    logger.warning(
                        "Failed to delete old sample avatar for template %s: %s",
                        str(updated.id),
                        str(e),
                    )
            if old_sample_company_logo_url and old_sample_company_logo_url != new_sample_company_logo_url:
                try:
                    from ..services.business_card_image_service import business_card_image_service
                    business_card_image_service.delete_image(old_sample_company_logo_url)
                except Exception as e:
                    logger.warning(
                        "Failed to delete old sample company logo for template %s: %s",
                        str(updated.id),
                        str(e),
                    )
            if old_sample_badge_logo_url and old_sample_badge_logo_url != new_sample_badge_logo_url:
                try:
                    from ..services.business_card_image_service import business_card_image_service
                    business_card_image_service.delete_image(old_sample_badge_logo_url)
                except Exception as e:
                    logger.warning(
                        "Failed to delete old sample badge logo for template %s: %s",
                        str(updated.id),
                        str(e),
                    )
            if (
                old_virtual_background_image_url
                and old_virtual_background_image_url != new_virtual_background_image_url
            ):
                try:
                    from ..services.business_card_image_service import business_card_image_service
                    business_card_image_service.delete_image(old_virtual_background_image_url)
                except Exception as e:
                    logger.warning(
                        "Failed to delete old virtual background image for template %s: %s",
                        str(updated.id),
                        str(e),
                    )
            ensure_business_card_for_template_editor(request.user, workspace_id, updated)
            return Response(serializer.data)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
        
    elif request.method == 'DELETE':
        if membership.role != 'admin':
            return Response({'detail': 'Only admins can delete templates.'}, status=status.HTTP_403_FORBIDDEN)
        # Delete template images from S3 if present
        from ..services.business_card_image_service import business_card_image_service
        if template.banner_image_url:
            try:
                business_card_image_service.delete_image(template.banner_image_url)
            except Exception as e:
                logger.warning("Failed to delete banner image for template %s: %s", str(template.id), str(e))
        if template.sample_avatar_image_url:
            try:
                business_card_image_service.delete_image(template.sample_avatar_image_url)
            except Exception as e:
                logger.warning("Failed to delete sample avatar for template %s: %s", str(template.id), str(e))
        if getattr(template, "sample_company_logo_url", None):
            try:
                business_card_image_service.delete_image(template.sample_company_logo_url)
            except Exception as e:
                logger.warning(
                    "Failed to delete sample company logo for template %s: %s",
                    str(template.id),
                    str(e),
                )
        if getattr(template, "sample_badge_logo_url", None):
            try:
                business_card_image_service.delete_image(template.sample_badge_logo_url)
            except Exception as e:
                logger.warning(
                    "Failed to delete sample badge logo for template %s: %s",
                    str(template.id),
                    str(e),
                )
        if getattr(template, "virtual_background_image_url", None):
            try:
                business_card_image_service.delete_image(template.virtual_background_image_url)
            except Exception as e:
                logger.warning(
                    "Failed to delete virtual background image for template %s: %s",
                    str(template.id),
                    str(e),
                )
        template.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def connection_follow_up_test_email_view(request, workspace_id):
    """
    Send a test connection follow-up email (merged sample data) to the current user.
    Body: { "lead_capture_config": { ... } } — same shape as template lead_capture_config.
    """
    from django.conf import settings

    from apps.workspaces.models import Workspace, WorkspaceMembership

    from ..models import BusinessCard
    from ..services.connection_follow_up_email import send_connection_follow_up_test

    membership = WorkspaceMembership.objects.filter(
        workspace_id=workspace_id,
        user=request.user,
        is_active=True,
    ).first()
    if not membership:
        return Response(
            {"detail": "Not a member of this workspace."},
            status=status.HTTP_403_FORBIDDEN,
        )

    workspace = Workspace.objects.filter(id=workspace_id).first()
    if not workspace:
        return Response(
            {"detail": "Workspace not found."},
            status=status.HTTP_404_NOT_FOUND,
        )

    cfg = request.data.get("lead_capture_config")
    if not isinstance(cfg, dict):
        return Response(
            {"detail": "lead_capture_config object is required."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    email = getattr(request.user, "email", None) or ""
    if not email.strip():
        return Response(
            {"detail": "User has no email address."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    card = (
        BusinessCard.objects.filter(user=request.user, workspace_id=workspace_id)
        .select_related("workspace")
        .first()
    )
    if card:
        from apps.users.services.connection_follow_up_email import public_card_url

        card_url = public_card_url(card)
    else:
        card_url = None
    member_name = (
        (card.full_name.strip() if card and card.full_name else "")
        or (getattr(request.user, "name", None) or "")
    )
    member_email = (
        (str(card.work_email).strip() if card and card.work_email else "")
        or email
    )
    company_name = (card.company_name.strip() if card and card.company_name else "") or ""

    ok, err = send_connection_follow_up_test(
        email,
        cfg,
        workspace=workspace,
        member_name=member_name,
        member_email=member_email,
        card_url=card_url,
        company_name=company_name,
    )
    if not ok:
        return Response(
            {"detail": err or "Failed to send test email."},
            status=status.HTTP_503_SERVICE_UNAVAILABLE,
        )
    return Response({"ok": True})


_BUSINESS_CARD_IMAGE_TYPES = frozenset({
    'image/jpeg',
    'image/jpg',
    'image/png',
    'image/gif',
    'image/webp',
})


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def business_card_presigned_url_view(request, workspace_id):
    """
    Generate a presigned URL for uploading a business card image.
    Following the pattern in apps/attachments/views.py.
    """
    import os
    import uuid
    import boto3
    from botocore.config import Config
    from apps.workspaces.models import WorkspaceMembership

    if not WorkspaceMembership.objects.filter(
        workspace_id=workspace_id,
        user=request.user,
        is_active=True,
    ).exists():
        return Response(
            {'error': 'You do not have access to this workspace.'},
            status=status.HTTP_403_FORBIDDEN,
        )

    file_name = request.data.get('fileName')
    file_type = (request.data.get('fileType') or '').lower()
    card_id = request.data.get('cardId')

    if not file_name or not file_type:
        return Response({'error': 'fileName and fileType are required.'}, status=status.HTTP_400_BAD_REQUEST)

    if file_type not in _BUSINESS_CARD_IMAGE_TYPES:
        return Response(
            {'error': 'Invalid file type. Allowed: JPEG, PNG, GIF, WebP'},
            status=status.HTTP_400_BAD_REQUEST,
        )
        
    aws_bucket = os.getenv('AWS_S3_BUCKET_NAME')
    aws_region = os.getenv('AWS_REGION', 'us-east-1')
    
    if not aws_bucket:
        return Response({'error': 'S3 bucket not configured.'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
        
    # Generate unique key - mathiverse/workspaceId/attachments/business-card/cardId/filename
    ext = os.path.splitext(file_name)[1]
    unique_name = f"{uuid.uuid4()}{ext}"
    folder_id = card_id if card_id else "uploads"
    s3_key = f"mathiverse/{workspace_id}/attachments/business-card/{folder_id}/{unique_name}"
    
    try:
        # Uses IAM Role or env vars automatically
        s3_client = boto3.client(
            's3',
            region_name=aws_region,
            config=Config(signature_version='s3v4')
        )
        
        presigned_url = s3_client.generate_presigned_url(
            'put_object',
            Params={
                'Bucket': aws_bucket,
                'Key': s3_key,
                # ContentType removed as per pattern in attachments/views.py to avoid preflight issues
            },
            ExpiresIn=3600 # 1 hour
        )
        
        return Response({
            'url': presigned_url,
            's3Key': s3_key,
            'publicUrl': f"https://{aws_bucket}.s3.{aws_region}.amazonaws.com/{s3_key}"
        })
    except Exception as e:
        return Response({'error': str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
