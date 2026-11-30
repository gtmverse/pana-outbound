import pytest
from django.test import RequestFactory

from apps.users.services.public_card_media import (
    build_public_media_url,
    is_key_allowed_for_workspace,
    is_our_s3_url,
    parse_s3_url,
    public_image_field_url,
)


@pytest.mark.parametrize(
    "url,expected",
    [
        (
            "https://mathiverse.s3.amazonaws.com/mathiverse/ws/attachments/banner.jpg",
            True,
        ),
        (
            "https://mathiverse.s3.us-east-1.amazonaws.com/mathiverse/ws/file.jpg?AWSAccessKeyId=AKIA",
            True,
        ),
        ("https://lh3.googleusercontent.com/a/photo", False),
        (None, False),
    ],
)
def test_is_our_s3_url(url, expected, settings, monkeypatch):
    monkeypatch.setenv("AWS_S3_BUCKET_NAME", "mathiverse")
    assert is_our_s3_url(url) is expected


def test_parse_s3_url_strips_query():
    bucket, key = parse_s3_url(
        "https://mathiverse.s3.us-east-1.amazonaws.com/mathiverse/ws/a.jpg?sig=1"
    )
    assert bucket == "mathiverse"
    assert key == "mathiverse/ws/a.jpg"


def test_public_image_field_url_uses_proxy_for_s3(settings):
    settings.API_BASE_URL = "https://api.example.com"
    factory = RequestFactory()
    request = factory.get("/")
    request.META["HTTP_HOST"] = "api.example.com"
    request.META["SERVER_PORT"] = "443"
    request.META["wsgi.url_scheme"] = "https"

    url = public_image_field_url(
        request,
        "card-uuid",
        "banner",
        "https://mathiverse.s3.amazonaws.com/mathiverse/ws/banner.jpg",
    )
    assert url is not None
    assert url.startswith("https://api.example.com")
    assert "AWSAccessKeyId" not in url
    assert "/api/public/business-cards/card-uuid/media/banner/" in url


def test_build_public_media_url_uses_api_base(settings):
    settings.API_BASE_URL = "https://eventsapi.pana.space"
    url = build_public_media_url(None, "card-uuid", "avatar")
    assert url == (
        "https://eventsapi.pana.space"
        "/api/public/business-cards/card-uuid/media/avatar/"
    )


def test_is_key_allowed_profile_picture_other_workspace():
    key = (
        "mathiverse/other-ws/attachments/profile-picture/user-123/photo.jpg"
    )
    assert is_key_allowed_for_workspace(key, "card-ws", user_id="user-123")
    assert not is_key_allowed_for_workspace(key, "card-ws", user_id="other-user")
    assert not is_key_allowed_for_workspace(key, "card-ws")


def test_banner_source_prefers_card_cover_over_template():
    from types import SimpleNamespace

    from apps.users.services.public_card_media import resolve_card_media_source_url

    card = SimpleNamespace(
        colors={"_banner_url": "https://cdn.example.com/cover.jpg"},
        template=SimpleNamespace(banner_image_url="https://cdn.example.com/template.jpg"),
        template_id=None,
    )
    assert (
        resolve_card_media_source_url(card, "banner")
        == "https://cdn.example.com/cover.jpg"
    )


def test_public_image_field_url_passthrough_external():
    external = "https://lh3.googleusercontent.com/a/photo"
    assert public_image_field_url(None, "id", "avatar", external) == external
