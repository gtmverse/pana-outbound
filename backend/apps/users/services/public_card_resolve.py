"""Resolve a public business card by UUID or optional public_slug."""

import uuid

from django.http import Http404
from django.shortcuts import get_object_or_404

from apps.users.models import BusinessCard


def resolve_public_business_card(identifier: str):
    """
    Lookup by primary key (UUID string) or by unique public_slug.
    """
    ident = (identifier or "").strip()
    if not ident:
        raise Http404("Card not found")
    qs = BusinessCard.objects.select_related(
        "template",
        "workspace",
        "user",
    )
    try:
        uuid.UUID(ident)
    except ValueError:
        return get_object_or_404(qs, public_slug=ident)
    return get_object_or_404(qs, pk=ident)
