"""Salesforce CRM sync adapter — uses query cursor (nextRecordsUrl), not OFFSET."""

from __future__ import annotations

import json
import logging
from datetime import datetime
from urllib.parse import urlparse

import requests

from apps.integrations.models import Connection
from apps.integrations.services import crm_fields, salesforce_fields
from apps.integrations.services import salesforce_service
from apps.integrations.services.credential_resolver import resolve_salesforce_auth
from apps.integrations.services.crm_sync.adapter import CrmSyncAdapter
from apps.integrations.services.crm_sync.types import CanonicalContact, ContactPage, ContactSyncPreview

logger = logging.getLogger(__name__)


def _parse_cursor(cursor: str | None) -> dict:
    if not cursor:
        return {'phase': 'contact', 'url': ''}
    try:
        return json.loads(cursor)
    except (json.JSONDecodeError, TypeError):
        return {'phase': 'contact', 'url': ''}


def _encode_cursor(phase: str, url: str = '') -> str:
    return json.dumps({'phase': phase, 'url': url})


class SalesforceCrmSyncAdapter(CrmSyncAdapter):
    provider_key = 'salesforce'

    def default_page_size(self) -> int:
        return salesforce_service.CONTACTS_PAGE_SIZE

    def _integration_and_token(self, connection: Connection):
        integration = resolve_salesforce_auth(connection.workspace_id)
        if integration is None:
            return None, None, 'Salesforce is not connected for this workspace.'
        token, err = salesforce_service.get_valid_access_token(integration)
        return integration, token, err

    def _fetch_query_page(
        self,
        integration,
        access_token: str,
        *,
        soql: str | None = None,
        next_url: str | None = None,
    ) -> tuple[list, str | None, bool, str | None]:
        """Run initial SOQL or follow nextRecordsUrl."""
        headers = salesforce_service._api_headers(access_token)
        try:
            if next_url:
                path = urlparse(next_url).path
                query = urlparse(next_url).query
                url = f'{integration.instance_url.rstrip("/")}{path}'
                if query:
                    url = f'{url}?{query}'
                resp = requests.get(url, headers=headers, timeout=30)
            else:
                base = salesforce_service._api_base(integration)
                resp = requests.get(
                    f'{base}/query/',
                    headers=headers,
                    params={'q': soql},
                    timeout=30,
                )
            if resp.status_code != 200:
                return [], None, False, resp.text or f'HTTP {resp.status_code}'
            data = resp.json()
            records = data.get('records') or []
            next_records = data.get('nextRecordsUrl')
            done = data.get('done', True)
            return records, next_records, not done, None
        except requests.RequestException as exc:
            logger.exception('Salesforce query failed: %s', exc)
            return [], None, False, str(exc)

    def _first_query_page(self, connection: Connection, integration, access_token: str, sf_object: str, template: str):
        """
        First page of a sync query, selecting our event fields too. A stored
        field deleted in Salesforce fails the whole query, so it is run again
        without them rather than failing the sync.
        """
        field_map = crm_fields.stored_field_map(connection, salesforce_fields.CONFIG_KEY)
        names = salesforce_fields.field_names(field_map, sf_object)
        extra = ''.join(f', {name}' for name in names)
        result = self._fetch_query_page(integration, access_token, soql=template.format(extra=extra))
        if result[3] and names:
            logger.warning('Salesforce %s query with event fields failed, retrying without: %s', sf_object, result[3])
            result = self._fetch_query_page(integration, access_token, soql=template.format(extra=''))
        return result

    def build_upsert_hook(self, connection: Connection):
        """After each page, read the event fields back onto the synced leads."""
        field_map = crm_fields.stored_field_map(connection, salesforce_fields.CONFIG_KEY)
        if not field_map:
            return None
        return crm_fields.build_sync_hook(
            lambda raw: salesforce_fields.extract_custom_values(raw, field_map), 'Salesforce'
        )

    def _count_soql(self, integration, access_token: str, soql: str) -> tuple[int, str | None]:
        headers = salesforce_service._api_headers(access_token)
        try:
            base = salesforce_service._api_base(integration)
            resp = requests.get(
                f'{base}/query/',
                headers=headers,
                params={'q': soql},
                timeout=30,
            )
            if resp.status_code != 200:
                return 0, resp.text or f'HTTP {resp.status_code}'
            data = resp.json()
            return int(data.get('totalSize') or 0), None
        except requests.RequestException as exc:
            return 0, str(exc)

    def preview_contact_sync(self, connection: Connection) -> ContactSyncPreview:
        integration, access_token, err = self._integration_and_token(connection)
        if err or not access_token or integration is None:
            return ContactSyncPreview(message=err or 'Could not get access token')

        contact_count, c_err = self._count_soql(
            integration, access_token, 'SELECT COUNT() FROM Contact WHERE IsDeleted = false'
        )
        if c_err:
            return ContactSyncPreview(message=c_err)
        lead_count, l_err = self._count_soql(
            integration,
            access_token,
            'SELECT COUNT() FROM Lead WHERE IsDeleted = false AND IsConverted = false',
        )
        if l_err:
            return ContactSyncPreview(message=l_err)

        total = contact_count + lead_count
        return ContactSyncPreview(
            total_contacts=total,
            contacts_with_email=total,
            breakdown={'contacts': contact_count, 'leads': lead_count},
            message=(
                f'{total:,} Salesforce records available '
                f'({contact_count:,} contacts, {lead_count:,} leads).'
            ),
        )

    def fetch_contacts_page(
        self,
        connection: Connection,
        *,
        cursor: str | None = None,
        since: datetime | None = None,
        limit: int = 200,
    ) -> ContactPage:
        integration, access_token, err = self._integration_and_token(connection)
        if err or not access_token or integration is None:
            return ContactPage(records=[], error=err or 'Could not get access token')

        state = _parse_cursor(cursor)
        phase = state.get('phase') or 'contact'
        next_url = (state.get('url') or '').strip() or None

        if phase == 'contact':
            if next_url:
                records, next_records, has_more, fetch_err = self._fetch_query_page(
                    integration, access_token, next_url=next_url,
                )
            else:
                records, next_records, has_more, fetch_err = self._first_query_page(
                    connection,
                    integration,
                    access_token,
                    'Contact',
                    'SELECT Id, FirstName, LastName, Email, Phone, Title, Account.Name{extra} '
                    'FROM Contact WHERE IsDeleted = false '
                    'ORDER BY LastModifiedDate DESC '
                    f'LIMIT {limit}',
                )
            if fetch_err:
                return ContactPage(records=[], error=fetch_err)

            normalized = []
            for raw in records:
                contact = self._normalize_sf_record(raw, 'Contact')
                if contact:
                    normalized.append(contact)

            if has_more and next_records:
                return ContactPage(
                    records=normalized,
                    next_cursor=_encode_cursor('contact', next_records),
                    has_more=True,
                )
            # Move to Lead object type
            return ContactPage(
                records=normalized,
                next_cursor=_encode_cursor('lead', ''),
                has_more=True,
            )

        # phase == 'lead'
        if next_url:
            records, next_records, has_more, fetch_err = self._fetch_query_page(
                integration, access_token, next_url=next_url,
            )
        else:
            records, next_records, has_more, fetch_err = self._first_query_page(
                connection,
                integration,
                access_token,
                'Lead',
                'SELECT Id, FirstName, LastName, Email, Phone, Title, Company{extra} '
                'FROM Lead WHERE IsDeleted = false AND IsConverted = false '
                'ORDER BY LastModifiedDate DESC '
                f'LIMIT {limit}',
            )
        if fetch_err:
            return ContactPage(records=[], error=fetch_err)

        normalized = []
        for raw in records:
            contact = self._normalize_sf_record(raw, 'Lead')
            if contact:
                normalized.append(contact)

        next_cursor = _encode_cursor('lead', next_records) if has_more and next_records else None
        return ContactPage(
            records=normalized,
            next_cursor=next_cursor,
            has_more=bool(next_cursor),
        )

    def _normalize_sf_record(self, record: dict, sf_type: str) -> CanonicalContact | None:
        mapped = salesforce_service._normalize_sf_record(record, sf_type)
        crm_id = (mapped.get('crm_id') or '').strip()
        if not crm_id:
            return None
        first = mapped.get('first_name') or ''
        last = mapped.get('last_name') or ''
        email = mapped.get('email') or ''
        return CanonicalContact(
            crm_id=crm_id,
            email=email,
            first_name=first,
            last_name=last,
            display_name=f'{first} {last}'.strip() or email,
            phone=mapped.get('phone') or '',
            company=mapped.get('company') or '',
            job_title=mapped.get('title') or '',
            linkedin_url=mapped.get('linkedin_url') or '',
            crm_object_type=sf_type.lower(),
            raw=record,
        )

    def normalize_contact(self, raw: dict) -> CanonicalContact | None:
        sf_type = 'Contact' if raw.get('Account') is not None or 'Company' not in raw else 'Lead'
        return self._normalize_sf_record(raw, sf_type)
