import logging
import requests
from django.conf import settings
from django.core.cache import cache
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework import status
from django_ratelimit.core import is_ratelimited

# Google Places API (New) Endpoints
GOOGLE_PLACES_NEW_AUTOCOMPLETE_URL = "https://places.googleapis.com/v1/places:autocomplete"
GOOGLE_PLACES_NEW_DETAILS_BASE_URL = "https://places.googleapis.com/v1/places/"

logger = logging.getLogger(__name__)


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def autocomplete(request):
    """
    Search for places using Google Places Autocomplete API (New).
    GET .../autocomplete/?input=...&country=us
    Omit ``country`` (or pass empty) for worldwide suggestions — do not default to a region.
    """
    # Rate limit after DRF auth so key='user' is real users (not one shared
    # anonymous bucket). @ratelimit on the view runs before auth and caused 403.
    django_request = getattr(request, "_request", request)
    if is_ratelimited(
        request=django_request,
        group="google_places_autocomplete",
        key="user",
        rate="60/m",
        method="GET",
        increment=True,
    ):
        return Response(
            {
                "detail": "Too many autocomplete requests. Try again in a minute.",
            },
            status=status.HTTP_429_TOO_MANY_REQUESTS,
        )

    search_input = request.query_params.get('input')
    country_raw = (request.query_params.get('country') or '').strip().lower()
    # ISO 3166-1 alpha-2 only when narrowing (e.g. us, gb). Empty = no regional filter.
    country = country_raw if len(country_raw) == 2 and country_raw.isalpha() else ''

    if not search_input:
        return Response({'predictions': []})

    api_key = getattr(settings, 'GOOGLE_MAPS_API_KEY', None)
    if not api_key:
        return Response(
            {'error': 'Google Maps API key not configured'},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR
        )

    # Check cache
    cache_key = f"google_places_autocomplete_v2_{country or 'global'}_{search_input.lower()}"
    cached_data = cache.get(cache_key)
    if cached_data:
        return Response(cached_data)

    headers = {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': api_key,
    }

    payload = {'input': search_input}
    if country:
        payload['includedRegionCodes'] = [country.upper()]

    try:
        response = requests.post(GOOGLE_PLACES_NEW_AUTOCOMPLETE_URL, headers=headers, json=payload, timeout=30)
        response.raise_for_status()
        data = response.json()
        
        # Map New API response to the format expected by the frontend
        predictions = []
        for suggestion in data.get('suggestions', []):
            prediction = suggestion.get('placePrediction', {})
            predictions.append({
                'place_id': prediction.get('placeId'),
                'description': prediction.get('text', {}).get('text', '')
            })
        
        mapped_data = {'predictions': predictions}
        
        # Cache the result for 1 hour
        cache.set(cache_key, mapped_data, 3600)
        
        return Response(mapped_data)
    except Exception:
        logger.exception("Google Places autocomplete failed")
        return Response(
            {'error': 'Place search failed'},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR
        )

@api_view(['GET'])
@permission_classes([IsAuthenticated])
def details(request):
    """
    Get detailed information about a place using Google Places Details API (New).
    GET /api/v1/integrations/google-places/details/?place_id=...
    """
    place_id = request.query_params.get('place_id')

    if not place_id:
        return Response(
            {'error': 'place_id is required'},
            status=status.HTTP_400_BAD_REQUEST
        )

    api_key = getattr(settings, 'GOOGLE_MAPS_API_KEY', None)
    if not api_key:
        return Response(
            {'error': 'Google Maps API key not configured'},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR
        )

    # Check cache
    cache_key = f"google_places_details_v1_{place_id}"
    cached_data = cache.get(cache_key)
    if cached_data:
        return Response(cached_data)

    # Field mask for the New API to specify which fields we want
    field_mask = "id,displayName,formattedAddress,addressComponents,location,googleMapsUri"
    
    headers = {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': api_key,
        'X-Goog-FieldMask': field_mask
    }

    try:
        url = f"{GOOGLE_PLACES_NEW_DETAILS_BASE_URL}{place_id}"
        response = requests.get(url, headers=headers, timeout=30)
        response.raise_for_status()
        data = response.json()
        
        # Map New API response to the format expected by the frontend
        mapped_result = {
            'name': data.get('displayName', {}).get('text', ''),
            'formatted_address': data.get('formattedAddress', ''),
            'address_components': [
                {
                    'long_name': comp.get('longText', ''),
                    'short_name': comp.get('shortText', ''),
                    'types': comp.get('types', [])
                }
                for comp in data.get('addressComponents', [])
            ],
            'geometry': {
                'location': {
                    'lat': data.get('location', {}).get('latitude'),
                    'lng': data.get('location', {}).get('longitude')
                }
            },
            'url': data.get('googleMapsUri', '')
        }
        
        mapped_data = {'result': mapped_result}
        
        # Cache details for 24 hours
        cache.set(cache_key, mapped_data, 86400)
        
        return Response(mapped_data)
    except Exception:
        logger.exception("Google Places details failed")
        return Response(
            {'error': 'Place details lookup failed'},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR
        )
