"""HTTP client for the Chili Piper Edge API (API-key auth).

Every endpoint, body and response shape used here was checked against the
published OpenAPI spec (fire.chilipiper.com/api/fire-edge/public/org/docs/docs.yaml,
v1.754.0). The key goes in the Authorization header only — never in the URL,
never in an exception message, never in a log line.
"""

from __future__ import annotations

import logging
import time
from typing import Any
from urllib.parse import quote

import requests
from django.conf import settings

logger = logging.getLogger(__name__)

DEFAULT_BASE_URL = 'https://fire.chilipiper.com/api/fire-edge'
DEFAULT_TIMEOUT = 10  # seconds
MAX_ATTEMPTS = 3
MAX_RETRY_AFTER = 10  # seconds — never park a request worker longer than this
_ERROR_MESSAGE_LIMIT = 300


class ChiliPiperError(Exception):
    """Any failed Chili Piper call. `status_code` is None for network failures."""

    def __init__(self, message: str, *, status_code: int | None = None, error_code: str = ''):
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.error_code = error_code


class ChiliPiperAuthError(ChiliPiperError):
    """401 — the key is missing, revoked or wrong. The connection is no longer usable."""


class ChiliPiperPermissionError(ChiliPiperError):
    """403 — the key is valid but not scoped for this operation."""


class ChiliPiperUnavailable(ChiliPiperError):
    """Network failure, timeout, 5xx or 429 that survived the retries."""


class ChiliPiperClient:
    def __init__(self, api_key: str, *, base_url: str | None = None, timeout: float = DEFAULT_TIMEOUT):
        if not api_key:
            raise ValueError('Chili Piper API key is required')
        self._api_key = api_key
        self.base_url = (
            base_url or getattr(settings, 'CHILI_PIPER_API_BASE_URL', '') or DEFAULT_BASE_URL
        ).rstrip('/')
        self.timeout = timeout
        self._session = requests.Session()

    def __repr__(self) -> str:
        return f'<ChiliPiperClient {self.base_url}>'

    # -- operations ---------------------------------------------------------

    def health_ping(self) -> bool:
        """GET /v1/org/health/ping — 200 with text "ok" when the key is valid (perm api.ping)."""
        self._request('GET', '/v1/org/health/ping', idempotent=True, expect_json=False)
        return True

    def list_routers(self) -> list[dict]:
        """POST /v1/org/concierge/routers/concierge/list (perm concierge.read).

        The spec documents no request body; `{}` is sent until confirmed against a real key.
        Returns the raw `routers` array: [{router: {id, name, slug, ...}, formFields, workspaceId}].
        """
        data = self._request(
            'POST', '/v1/org/concierge/routers/concierge/list', json={}, idempotent=True
        )
        routers = (data or {}).get('routers') if isinstance(data, dict) else None
        return routers if isinstance(routers, list) else []

    def list_data_fields(self) -> list[dict]:
        """GET /v1/org/data-fields/list (perm data-field.read) — [{reference, objectType, label, dataType}]."""
        data = self._request('GET', '/v1/org/data-fields/list', idempotent=True)
        return data if isinstance(data, list) else []

    def find_users(self, query: str) -> list[dict]:
        """GET /v1/org/user/find?query= (perm user.read) — partial match on email/name.

        Returns PaginatedResult_User.results: [{id, name, email, slug (opt), licenses, workspaces}].
        """
        data = self._request(
            'GET', '/v1/org/user/find', params={'query': query, 'pageSize': 50}, idempotent=True
        )
        results = data.get('results') if isinstance(data, dict) else None
        return results if isinstance(results, list) else []

    def read_user(self, user_id: str) -> dict:
        """GET /v1/org/user/read/{userId} (perm user.read) — User {id, name, email, slug (opt), ...}."""
        data = self._request('GET', f'/v1/org/user/read/{quote(user_id, safe="")}', idempotent=True)
        return data if isinstance(data, dict) else {}

    def get_router(self, router_id: str) -> dict:
        """GET /v1/org/concierge/routers/concierge/{routerId} (perm concierge.read).

        → {id, slug, routing: {rows: [{outcome}], catchAll?: {outcome}}, ...}; a Schedule
        outcome names its host as distributionId / userId (+ additionalAssignments).
        """
        data = self._request(
            'GET', f'/v1/org/concierge/routers/concierge/{quote(router_id, safe="")}', idempotent=True
        )
        return data if isinstance(data, dict) else {}

    def list_distributions(self, *, page: int = 0, page_size: int = 50) -> dict:
        """PUT /v2/org/distribution/list (perm distribution.read) — read-only despite the verb.

        → {results: [{id, published: {distributionId, name, weights: {userId: weight}}}], total, page, pageSize}.
        """
        data = self._request(
            'PUT',
            '/v2/org/distribution/list',
            json={'page': page, 'pageSize': page_size},  # ListRequest: paging is top-level
            idempotent=True,
        )
        return data if isinstance(data, dict) else {}

    def route_lead(
        self,
        router_slug: str,
        form: dict[str, str],
        *,
        options: dict | None = None,
        interval: dict | None = None,
    ) -> dict:
        """POST /v1/org/concierge/routers/{routerSlug}/rest (perm concierge.schedule).

        Without `interval` → {routeId, routingLink, schedulingAllowed, ...}.
        With `interval` ({startsAt, duration}) → also schedulingData.startTimes.
        Nothing is booked here; see `schedule`.
        """
        body: dict[str, Any] = {'form': form}
        if options:
            body['options'] = options
        if interval:
            body['interval'] = interval
        data = self._request(
            'POST',
            f'/v1/org/concierge/routers/{router_slug}/rest',
            json=body,
            idempotent=False,  # creates a routing session
        )
        return data if isinstance(data, dict) else {}

    def schedule(self, route_id: str, start_time: str) -> dict:
        """POST /v1/org/concierge/routing/{routingId}/schedule-simple → {meetingId} (perm concierge.schedule)."""
        data = self._request(
            'POST',
            f'/v1/org/concierge/routing/{route_id}/schedule-simple',
            json={'startTime': start_time},
            idempotent=False,  # books a meeting — never blind-retry a 5xx
        )
        return data if isinstance(data, dict) else {}

    # -- transport ----------------------------------------------------------

    def _request(
        self,
        method: str,
        path: str,
        *,
        json: Any = None,
        params: dict | None = None,
        idempotent: bool,
        expect_json: bool = True,
    ):
        url = f'{self.base_url}{path}'
        headers = {
            'Authorization': f'Bearer {self._api_key}',
            'Accept': 'application/json' if expect_json else 'text/plain, application/json',
        }

        for attempt in range(1, MAX_ATTEMPTS + 1):
            last = attempt == MAX_ATTEMPTS
            try:
                kwargs: dict[str, Any] = {'headers': headers, 'json': json, 'timeout': self.timeout}
                if params:
                    kwargs['params'] = params
                response = self._session.request(method, url, **kwargs)
            except requests.ConnectTimeout as exc:
                # Never reached the server — safe to retry even a mutating call.
                if last:
                    raise ChiliPiperUnavailable('Chili Piper did not respond (connect timeout)') from exc
                self._sleep(attempt, None)
                continue
            except requests.RequestException as exc:
                # Read timeout / reset: the server may already have acted on it.
                if idempotent and not last:
                    self._sleep(attempt, None)
                    continue
                raise ChiliPiperUnavailable(
                    f'Chili Piper request failed ({type(exc).__name__})'
                ) from exc

            status = response.status_code
            if 200 <= status < 300:
                if not expect_json:
                    return response.text
                if not response.content:
                    return None
                try:
                    return response.json()
                except ValueError as exc:
                    raise ChiliPiperError(
                        'Chili Piper returned a non-JSON response', status_code=status
                    ) from exc

            retryable = status == 429 or (idempotent and status >= 500)
            if retryable and not last:
                logger.warning(
                    'Chili Piper %s %s returned %s — retry %s/%s',
                    method, path, status, attempt, MAX_ATTEMPTS - 1,
                )
                self._sleep(attempt, response.headers.get('Retry-After'))
                continue

            raise self._error_for(response)

        raise ChiliPiperUnavailable('Chili Piper request failed')  # pragma: no cover

    def _error_for(self, response) -> ChiliPiperError:
        status = response.status_code
        error_code, detail = '', ''
        try:
            body = response.json()
            if isinstance(body, dict):
                error_code = str(body.get('errorCode') or '')
                detail = str(body.get('errorMessage') or '')
        except ValueError:
            detail = (response.text or '').strip()
        detail = self._scrub(detail)[:_ERROR_MESSAGE_LIMIT]

        if status == 401:
            return ChiliPiperAuthError(
                'Chili Piper rejected the API key (401). Reconnect with a valid key.',
                status_code=status, error_code=error_code,
            )
        if status == 403:
            return ChiliPiperPermissionError(
                'The Chili Piper API key is not allowed to perform this operation (403)'
                + (f': {detail}' if detail else '.'),
                status_code=status, error_code=error_code,
            )
        if status == 429 or status >= 500:
            return ChiliPiperUnavailable(
                f'Chili Piper is unavailable right now ({status}).',
                status_code=status, error_code=error_code,
            )
        return ChiliPiperError(
            f'Chili Piper error {status}' + (f': {detail}' if detail else ''),
            status_code=status, error_code=error_code,
        )

    def _scrub(self, text: str) -> str:
        return text.replace(self._api_key, '***') if text else text

    @staticmethod
    def _sleep(attempt: int, retry_after: str | None) -> None:
        delay = 0.5 * (2 ** (attempt - 1))
        if retry_after:
            try:
                delay = max(delay, float(retry_after))
            except ValueError:
                pass  # HTTP-date form — keep exponential backoff
        time.sleep(min(delay, MAX_RETRY_AFTER))
