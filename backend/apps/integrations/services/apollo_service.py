import logging
import threading
from typing import Any

import requests
from django.conf import settings

logger = logging.getLogger(__name__)

# Apollo's error code (e.g. BILLING.AUTHORIZATION.PROSPECTING_PAUSED_FOR_PAYMENT)
# from the last failed call on this thread.
_last_error = threading.local()


def _remember_error(response) -> None:
    code = ""
    try:
        body = response.json() or {}
        details = body.get("error_details") or {}
        code = str(details.get("code") or body.get("error_code") or "")
    except Exception:
        pass
    _last_error.code = code


class ApolloService:
    PEOPLE_MATCH_URL = "https://api.apollo.io/v1/people/match"
    PEOPLE_SEARCH_URL = "https://api.apollo.io/api/v1/mixed_people/api_search"
    ORG_ENRICH_URL = "https://api.apollo.io/api/v1/organizations/enrich"
    SEARCH_MAX_PER_PAGE = 100

    @classmethod
    def _headers(cls) -> dict | None:
        api_key = getattr(settings, "APOLLO_API_KEY", None)
        if not api_key:
            logger.warning("Apollo API key not configured")
            return None
        return {
            "Cache-Control": "no-cache",
            "Content-Type": "application/json",
            "X-Api-Key": api_key,
        }

    @classmethod
    def last_error_code(cls) -> str:
        """Apollo's error code from the last failed call on this thread, or ''."""
        return getattr(_last_error, "code", "") or ""

    @classmethod
    def match_person(cls, email: str) -> tuple[dict | None, int]:
        """Match and enrich person data by email."""
        return cls.match_person_params(email=email)

    @classmethod
    def match_person_params(cls, **params: Any) -> tuple[dict | None, int]:
        """
        Match and enrich person data using Apollo.io People Match API.
        Accepts email, linkedin_url, first_name, last_name, organization_name, etc.
        Returns (person_data, status_code).
        """
        _last_error.code = ""
        headers = cls._headers()
        if not headers:
            return None, 401

        payload = {k: v for k, v in params.items() if v}
        if not payload:
            return None, 400

        # Apollo documents reveal/webhook flags as query params. Phone reveal
        # is rejected if webhook_url is only in the JSON body.
        reveal_keys = {
            "reveal_personal_emails",
            "reveal_phone_number",
            "webhook_url",
        }
        query = {}
        body = {}
        for key, value in payload.items():
            if key in reveal_keys:
                query[key] = str(value).lower() if isinstance(value, bool) else value
            else:
                body[key] = value

        try:
            response = requests.post(
                cls.PEOPLE_MATCH_URL,
                params=query or None,
                json=body,
                headers=headers,
                timeout=15,
            )
            if response.status_code == 200:
                data = response.json()
                try:
                    from apps.billing.services.credits.providers import (
                        record_apollo_people_match,
                    )

                    record_apollo_people_match(payload)
                except Exception:
                    logger.exception("Failed to record Apollo people-match credits")
                return data.get("person"), 200
            _remember_error(response)
            logger.warning(
                "Apollo API error: %s - %s",
                response.status_code,
                response.text[:500],
            )
            return None, response.status_code
        except requests.RequestException as exc:
            logger.exception("Apollo API request failed: %s", exc)
            return None, 500

    @classmethod
    def search_people(
        cls,
        filters: dict[str, Any],
        *,
        page: int = 1,
        per_page: int = 25,
    ) -> tuple[dict | None, int]:
        """
        Apollo People API Search. Uses no credits and returns no emails or phones:
        each person has an id, first name, masked last name, title and company
        name. Unlock a person with match_person_params(id=...).

        filters use Apollo's names without the [] suffix, e.g.
        {"person_titles": [...], "person_locations": [...]}.
        Returns ({"people": [...], "total_entries": n}, status_code).
        """
        _last_error.code = ""
        headers = cls._headers()
        if not headers:
            return None, 401

        query: dict[str, Any] = {
            "page": max(1, int(page)),
            "per_page": max(1, min(int(per_page), cls.SEARCH_MAX_PER_PAGE)),
        }
        for key, value in filters.items():
            if value in (None, "", [], {}):
                continue
            if isinstance(value, (list, tuple)):
                query[f"{key}[]"] = list(value)
            elif isinstance(value, dict):
                for sub_key, sub_value in value.items():
                    if sub_value is not None:
                        query[f"{key}[{sub_key}]"] = sub_value
            elif isinstance(value, bool):
                query[key] = str(value).lower()
            else:
                query[key] = value

        try:
            response = requests.post(
                cls.PEOPLE_SEARCH_URL,
                params=query,
                json={},
                headers=headers,
                timeout=20,
            )
            if response.status_code == 200:
                data = response.json() or {}
                return {
                    "people": data.get("people") or [],
                    "total_entries": data.get("total_entries") or 0,
                }, 200
            _remember_error(response)
            logger.warning(
                "Apollo people search error: %s - %s",
                response.status_code,
                response.text[:500],
            )
            return None, response.status_code
        except requests.RequestException as exc:
            logger.exception("Apollo people search request failed: %s", exc)
            return None, 500

    @classmethod
    def enrich_organization(
        cls,
        *,
        domain: str | None = None,
        name: str | None = None,
        linkedin_url: str | None = None,
        website: str | None = None,
    ) -> tuple[dict | None, int]:
        """
        Enrich company firmographics via Apollo Organization Enrichment API.
        Returns (organization_data, status_code).
        """
        _last_error.code = ""
        headers = cls._headers()
        if not headers:
            return None, 401

        params = {
            k: v
            for k, v in {
                "domain": domain,
                "name": name,
                "linkedin_url": linkedin_url,
                "website": website,
            }.items()
            if v
        }
        if not params:
            return None, 400

        try:
            response = requests.get(
                cls.ORG_ENRICH_URL,
                params=params,
                headers=headers,
                timeout=15,
            )
            if response.status_code == 200:
                data = response.json()
                try:
                    from apps.billing.services.credits.providers import (
                        record_apollo_org_enrich,
                    )

                    record_apollo_org_enrich(params)
                except Exception:
                    logger.exception("Failed to record Apollo org-enrich credits")
                return data.get("organization"), 200
            _remember_error(response)
            logger.warning(
                "Apollo org enrich error: %s - %s",
                response.status_code,
                response.text[:500],
            )
            return None, response.status_code
        except requests.RequestException as exc:
            logger.exception("Apollo org enrich request failed: %s", exc)
            return None, 500
