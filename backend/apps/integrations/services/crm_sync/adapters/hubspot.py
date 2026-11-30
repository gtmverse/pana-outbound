"""HubSpot CRM sync adapter."""

from __future__ import annotations

from datetime import datetime

import requests

from apps.integrations.models import Connection
from apps.integrations.services import hubspot_crm_snapshot, hubspot_properties, hubspot_service
from apps.integrations.services.credential_resolver import resolve_hubspot_auth
from apps.integrations.services.crm_sync.adapter import CrmSyncAdapter
from apps.integrations.services.crm_sync.types import CanonicalContact, ContactPage, ContactSyncPreview


class HubSpotCrmSyncAdapter(CrmSyncAdapter):
    provider_key = 'hubspot'

    def default_page_size(self) -> int:
        return hubspot_service.CONTACTS_PAGE_LIMIT

    def _access_token(self, connection: Connection) -> tuple[str | None, str | None]:
        integration = resolve_hubspot_auth(connection.workspace_id)
        if integration is None:
            return None, 'HubSpot is not connected for this workspace.'
        return hubspot_service.get_valid_access_token(integration)

    def preview_contact_sync(self, connection: Connection) -> ContactSyncPreview:
        access_token, err = self._access_token(connection)
        if err or not access_token:
            return ContactSyncPreview(message=err or 'Could not get access token')

        url = f'{hubspot_service.HUBSPOT_API_BASE}/crm/v3/objects/contacts/search'
        body = {
            'filterGroups': [
                {
                    'filters': [
                        {
                            'propertyName': 'email',
                            'operator': 'HAS_PROPERTY',
                        }
                    ]
                }
            ],
            'limit': 1,
        }
        headers = {
            'Authorization': f'Bearer {access_token}',
            'Content-Type': 'application/json',
        }

        try:
            resp = requests.post(url, json=body, headers=headers, timeout=30)
            if resp.status_code != 200:
                return ContactSyncPreview(message=resp.text[:300] or f'HTTP {resp.status_code}')
            data = resp.json()
            with_email = int(data.get('total') or 0)
        except Exception as exc:
            return ContactSyncPreview(message=str(exc))

        # Total contacts (including those without email — they will be skipped on sync)
        all_body = {'filterGroups': [], 'limit': 1}
        try:
            resp_all = requests.post(url, json=all_body, headers=headers, timeout=30)
            total = int((resp_all.json() or {}).get('total') or 0) if resp_all.status_code == 200 else with_email
        except Exception:
            total = with_email

        return ContactSyncPreview(
            total_contacts=total,
            contacts_with_email=with_email,
            message=f'{with_email:,} contacts with email can be imported (of {total:,} total in HubSpot).',
        )

    def fetch_contacts_page(
        self,
        connection: Connection,
        *,
        cursor: str | None = None,
        since: datetime | None = None,
        limit: int = 100,
    ) -> ContactPage:
        access_token, err = self._access_token(connection)
        if err or not access_token:
            return ContactPage(records=[], error=err or 'Could not get access token')

        property_map = hubspot_properties.resolve_property_map(connection, access_token)
        results, next_after, fetch_err = hubspot_service.fetch_contacts_page(
            access_token,
            limit=limit,
            after=cursor,
            since=since,
            properties=hubspot_service.contact_properties_for_sync(property_map),
        )
        if fetch_err:
            return ContactPage(records=[], error=fetch_err)

        # A portal that already had a LinkedIn property under another internal
        # name is read through the name provisioning matched.
        linkedin_name = (property_map.get(hubspot_properties.LINKEDIN_PROFILE) or {}).get('name')
        records = []
        for raw in results:
            props = raw.get('properties') or {}
            if linkedin_name and linkedin_name != 'linkedin_url' and props.get(linkedin_name):
                props['linkedin_url'] = props[linkedin_name]
            contact = self.normalize_contact(raw)
            if contact:
                records.append(contact)

        return ContactPage(
            records=records,
            next_cursor=next_after,
            has_more=bool(next_after),
        )

    def build_upsert_hook(self, connection: Connection):
        """
        After each page: read our custom properties (interest level, tags,
        notes, follow-up, LinkedIn) back onto the leads, then apply the
        sync-only snapshot (lifecycle, meetings, deals, company).
        """
        stage_labels: dict | None = None

        def hook(pairs: list) -> list[str]:
            nonlocal stage_labels
            access_token, err = self._access_token(connection)
            if err or not access_token:
                return [err or 'Could not get access token']
            if stage_labels is None:
                stage_labels = hubspot_crm_snapshot.fetch_deal_stage_labels(access_token)
            return hubspot_crm_snapshot.enrich_synced_leads(
                access_token,
                [(lead, contact.raw) for lead, contact in pairs],
                property_map=hubspot_properties.get_property_map(connection),
                option_labels=hubspot_properties.get_option_labels(connection),
                stage_labels=stage_labels,
            )

        return hook

    def normalize_contact(self, raw: dict) -> CanonicalContact | None:
        crm_id = str(raw.get('id') or '').strip()
        if not crm_id:
            return None
        mapped = hubspot_service.contact_properties_to_lead_data(raw)
        return CanonicalContact(
            crm_id=crm_id,
            email=(mapped.get('email') or '').strip(),
            first_name=(mapped.get('first_name') or '').strip(),
            last_name=(mapped.get('last_name') or '').strip(),
            display_name=(mapped.get('display_name') or '').strip(),
            phone=(mapped.get('phone') or '').strip(),
            company=(mapped.get('company') or '').strip(),
            job_title=(mapped.get('job_title') or '').strip(),
            country=(mapped.get('country') or '').strip(),
            city=(mapped.get('city') or '').strip(),
            website=(mapped.get('website') or '').strip(),
            linkedin_url=(mapped.get('linkedin_url') or '').strip(),
            crm_object_type='contact',
            raw=raw,
        )
