
from __future__ import annotations

import os
from typing import Any, Iterator

import requests
from django.conf import settings


class UnipileError(RuntimeError):
    def __init__(self, status: int, body: Any):
        super().__init__(f"Unipile API error {status}: {body}")
        self.status = status
        self.body = body

    @property
    def is_transient(self) -> bool:
        return self.status in (408, 429, 500, 502, 503, 504)


CHECKPOINT_TYPES = frozenset({
    "OTP",
    "2FA",
    "IN_APP_VALIDATION",
    "CAPTCHA",
    "PHONE_REGISTER",
    "CHECKPOINT",
})

LIVE_SOURCE_STATUSES = frozenset({"OK", "CREATION_SUCCESS", "CONNECTED", "SYNC_SUCCESS"})

DEAD_SOURCE_STATUSES = frozenset({
    "CREDENTIALS", "ERROR", "STOPPED", "DELETED", "DISCONNECTED", "PERMISSIONS",
})

_CHECKPOINT_BODY_STATUSES = frozenset({"CHECKPOINT", "CREDENTIALS", "PENDING"})


class CheckpointRequired(UnipileError):

    def __init__(self, body: dict):
        super().__init__(202, body)
        self.account_id = body.get("account_id") or body.get("id")
        checkpoint = body.get("checkpoint")
        if isinstance(checkpoint, dict):
            self.checkpoint = checkpoint
        elif str(body.get("type", "")).upper() in CHECKPOINT_TYPES:
            self.checkpoint = {k: v for k, v in body.items() if k != "account_id"}
        else:
            self.checkpoint = {}

    @property
    def type(self) -> str:
        return str(self.checkpoint.get("type") or "UNKNOWN").upper()

    @property
    def source(self) -> str:
        return str(
            self.checkpoint.get("source")
            or self.checkpoint.get("destination")
            or ""
        )


def _is_checkpoint_body(body: Any) -> bool:
    if not isinstance(body, dict):
        return False
    if body.get("checkpoint"):
        return True
    if str(body.get("object", "")).upper() == "CHECKPOINT":
        return True
    if str(body.get("status", "")).upper() in _CHECKPOINT_BODY_STATUSES:
        return True
    if str(body.get("type", "")).upper() in CHECKPOINT_TYPES:
        return True
    return False


class Unipile:
    def __init__(self, dsn: str | None = None, api_key: str | None = None):
        self.dsn = (
            dsn
            or getattr(settings, "UNIPILE_DSN", "")
            or os.environ.get("UNIPILE_DSN", "")
        ).strip().rstrip("/")
        if self.dsn and not (self.dsn.startswith("http://") or self.dsn.startswith("https://")):
            self.dsn = f"https://{self.dsn}"
        self.api_key = (
            api_key
            or getattr(settings, "UNIPILE_API_KEY", "")
            or os.environ.get("UNIPILE_API_KEY", "")
        ).strip()
        missing = [
            name for name, value in
            (("UNIPILE_DSN", self.dsn), ("UNIPILE_API_KEY", self.api_key))
            if not value
        ]
        if missing:
            raise ValueError(
                f"Unipile is not configured: set {' and '.join(missing)} in the environment."
            )

        self.session = requests.Session()
        self.session.headers.update(
            {"X-API-KEY": self.api_key, "accept": "application/json"}
        )


    def _request(self, method: str, path: str, **kwargs) -> Any:
        url = f"{self.dsn}/api/v1{path}"
        timeout = kwargs.pop("timeout", 15)
        checkpoint_aware = kwargs.pop("checkpoint_aware", False)
        try:
            resp = self.session.request(method, url, timeout=timeout, **kwargs)
        except requests.RequestException as req_err:
            raise UnipileError(503, f"Failed to connect to Unipile DSN: {req_err}")

        if resp.status_code in (502, 503, 504):
            clean_msg = f"Unipile API gateway returned HTTP {resp.status_code} Bad Gateway"
            raise UnipileError(resp.status_code, clean_msg)

        try:
            body = resp.json()
        except ValueError:
            body = resp.text

        if resp.ok and checkpoint_aware and _is_checkpoint_body(body):
            raise CheckpointRequired(body)
        if not resp.ok:
            clean_body = body
            if isinstance(body, str) and body.strip().startswith("<"):
                clean_body = f"Unipile API error {resp.status_code}"
            raise UnipileError(resp.status_code, clean_body)
        return body

    def _paginate(
        self, path: str, params: dict | None = None, max_items: int | None = None
    ) -> Iterator[dict]:
        params = dict(params or {})
        seen = 0
        while True:
            page = self._request("GET", path, params=params)
            for item in page.get("items", []):
                yield item
                seen += 1
                if max_items is not None and seen >= max_items:
                    return
            cursor = page.get("cursor")
            if not cursor:
                return
            params["cursor"] = cursor


    def list_accounts(self) -> list[dict]:
        return list(self._paginate("/accounts"))

    def get_account(self, account_id: str) -> dict:
        return self._request("GET", f"/accounts/{account_id}", checkpoint_aware=True)

    def delete_account(self, account_id: str) -> Any:
        return self._request("DELETE", f"/accounts/{account_id}")

    def get_own_profile(self, account_id: str) -> dict:
        return self._request("GET", "/users/me", params={"account_id": account_id})

    def hosted_auth_link(
        self,
        expires_on: str,
        providers: list[str] | None = None,
        success_redirect_url: str | None = None,
        failure_redirect_url: str | None = None,
        notify_url: str | None = None,
        name: str | None = None,
    ) -> str:
        payload: dict[str, Any] = {
            "type": "create",
            "providers": providers or ["LINKEDIN"],
            "api_url": self.dsn,
            "expiresOn": expires_on,
        }
        for key, value in (
            ("success_redirect_url", success_redirect_url),
            ("failure_redirect_url", failure_redirect_url),
            ("notify_url", notify_url),
            ("name", name),
        ):
            if value:
                payload[key] = value
        return self._request("POST", "/hosted/accounts/link", json=payload)["url"]

    def connect_linkedin_credentials(self, username: str, password: str) -> dict:
        return self._request(
            "POST",
            "/accounts",
            json={"provider": "LINKEDIN", "username": username, "password": password},
            checkpoint_aware=True,
        )

    def connect_linkedin_cookie(self, li_at: str, user_agent: str | None = None) -> dict:
        payload = {"provider": "LINKEDIN", "access_token": li_at}
        if user_agent:
            payload["user_agent"] = user_agent
        return self._request("POST", "/accounts", json=payload, checkpoint_aware=True)

    def solve_checkpoint(self, account_id: str, code: str) -> dict:
        return self._request(
            "POST",
            "/accounts/checkpoint",
            json={"provider": "LINKEDIN", "account_id": account_id, "code": code},
            checkpoint_aware=True,
        )


    def get_profile(self, account_id: str, identifier: str) -> dict:
        return self._request(
            "GET", f"/users/{identifier}", params={"account_id": account_id}
        )

    def list_relations(
        self, account_id: str, limit: int = 100, max_items: int | None = None
    ) -> list[dict]:
        return list(
            self._paginate(
                "/users/relations",
                {"account_id": account_id, "limit": min(limit, 100)},
                max_items=max_items,
            )
        )

    def iter_relations(self, account_id: str, page_size: int = 100) -> Iterator[dict]:
        return self._paginate(
            "/users/relations", {"account_id": account_id, "limit": min(page_size, 100)}
        )

    def send_invitation(
        self, account_id: str, provider_id: str, message: str | None = None
    ) -> dict:
        payload = {"account_id": account_id, "provider_id": provider_id}
        if message:
            payload["message"] = message
        return self._request("POST", "/users/invite", json=payload)


    def search(
        self,
        account_id: str,
        body: dict[str, Any],
        cursor: str | None = None,
        limit: int = 25,
    ) -> dict:
        params: dict[str, Any] = {"account_id": account_id, "limit": limit}
        if cursor:
            params["cursor"] = cursor
        return self._request("POST", "/linkedin/search", params=params, json=body)

    def search_people(
        self,
        account_id: str,
        keywords: str = "",
        advanced_keywords: dict[str, str] | None = None,
        location: list[str] | None = None,
        industry: list[str] | None = None,
        company: list[str] | None = None,
        past_company: list[str] | None = None,
        school: list[str] | None = None,
        service: list[str] | None = None,
        connections_of: list[str] | None = None,
        followers_of: list[str] | None = None,
        profile_language: list[str] | None = None,
        network_distance: list[int] | None = None,
        open_to: list[str] | None = None,
        api: str = "classic",
        cursor: str | None = None,
        limit: int = 25,
    ) -> dict:
        body: dict[str, Any] = {"api": api, "category": "people"}

        if keywords:
            body["keywords"] = keywords

        advanced = {k: v for k, v in (advanced_keywords or {}).items() if v}
        if advanced:
            body["advanced_keywords"] = advanced

        for name, values in (
            ("location", location),
            ("industry", industry),
            ("company", company),
            ("past_company", past_company),
            ("school", school),
            ("service", service),
            ("connections_of", connections_of),
            ("followers_of", followers_of),
            ("profile_language", profile_language),
            ("network_distance", network_distance),
            ("open_to", open_to),
        ):
            if values:
                body[name] = values

        return self.search(account_id, body, cursor=cursor, limit=limit)

    def search_by_url(
        self, account_id: str, url: str, cursor: str | None = None, limit: int = 25
    ) -> dict:
        return self.search(account_id, {"url": url}, cursor=cursor, limit=limit)

    def search_parameters(
        self, account_id: str, param_type: str, keywords: str, limit: int = 20
    ) -> list[dict]:
        result = self._request(
            "GET",
            "/linkedin/search/parameters",
            params={
                "account_id": account_id,
                "type": param_type,
                "keywords": keywords,
                "limit": limit,
            },
        )
        return result.get("items", [])


    def list_chats(self, account_id: str | None = None, limit: int = 50) -> list[dict]:
        params: dict[str, Any] = {"limit": min(limit, 100)}
        if account_id:
            params["account_id"] = account_id
        return list(self._paginate("/chats", params, max_items=limit))

    def list_messages(self, chat_id: str, limit: int = 50) -> list[dict]:
        return list(
            self._paginate(
                f"/chats/{chat_id}/messages", {"limit": min(limit, 100)}, max_items=limit
            )
        )

    def list_chat_attendees(
        self, account_id: str, limit: int = 100, max_items: int | None = None
    ) -> list[dict]:
        return list(
            self._paginate(
                "/chat_attendees",
                {"account_id": account_id, "limit": limit},
                max_items=max_items,
            )
        )

    def resolve_attendees(
        self, account_id: str, provider_ids: set[str], page_size: int = 100
    ) -> dict[str, dict]:
        wanted = {pid for pid in provider_ids if pid}
        found: dict[str, dict] = {}
        if not wanted:
            return found

        for attendee in self._paginate(
            "/chat_attendees", {"account_id": account_id, "limit": page_size}
        ):
            provider_id = attendee.get("provider_id")
            if provider_id in wanted:
                found[provider_id] = attendee
                if len(found) == len(wanted):
                    break
        return found

    def get_premium_features(self, account_id: str) -> list[str]:
        account = self.get_account(account_id)
        im = (account.get("connection_params") or {}).get("im") or {}
        return [str(f).lower() for f in (im.get("premiumFeatures") or [])]

    def start_chat(
        self,
        account_id: str,
        attendee_ids: list[str],
        text: str,
        subject: str | None = None,
        inmail: bool = False,
        linkedin_api: str = "classic",
    ) -> dict:
        form: list[tuple[str, tuple[None, str]]] = [
            ("account_id", (None, account_id)),
            ("text", (None, text)),
        ]
        form += [("attendees_ids", (None, aid)) for aid in attendee_ids]
        if subject:
            form.append(("subject", (None, subject)))
        if inmail:
            form.append(("linkedin[api]", (None, linkedin_api)))
            if linkedin_api == "classic":
                form.append(("linkedin[inmail]", (None, "true")))
        return self._request("POST", "/chats", files=form)

    def send_message(self, chat_id: str, text: str) -> dict:
        path = f"/chats/{chat_id}/messages"
        try:
            return self._request("POST", path, files=[("text", (None, text))])
        except UnipileError as err:
            if err.status not in (400, 415):
                raise
            return self._request("POST", path, json={"text": text})
