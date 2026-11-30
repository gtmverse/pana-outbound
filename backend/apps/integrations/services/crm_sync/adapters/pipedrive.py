"""Pipedrive CRM sync adapter."""

from __future__ import annotations

from datetime import datetime

from apps.integrations.models import Connection
from apps.integrations.services import crm_fields, pipedrive_fields, pipedrive_service
from apps.integrations.services.credential_resolver import resolve_pipedrive_auth
from apps.integrations.services.crm_sync.adapter import CrmSyncAdapter
from apps.integrations.services.crm_sync.types import CanonicalContact, ContactPage, ContactSyncPreview


class PipedriveCrmSyncAdapter(CrmSyncAdapter):
    provider_key = 'pipedrive'

    def default_page_size(self) -> int:
        return pipedrive_service.PERSONS_PAGE_LIMIT

    def _access_token(self, connection: Connection) -> tuple[object | None, str | None, str | None]:
        integration = resolve_pipedrive_auth(connection.workspace_id)
        if integration is None:
            return None, None, 'Pipedrive is not connected for this workspace.'
        token, err = pipedrive_service.get_valid_access_token(integration)
        return integration, token, err

    def preview_contact_sync(self, connection: Connection) -> ContactSyncPreview:
        integration, access_token, err = self._access_token(connection)
        if err or not access_token or integration is None:
            return ContactSyncPreview(message=err or 'Could not get access token')

        persons, has_more = pipedrive_service.fetch_persons_page(
            integration, access_token, start=0, limit=1
        )
        if has_more:
            return ContactSyncPreview(
                estimate=True,
                message='Pipedrive has multiple pages of persons — sync will pull all available records.',
            )
        return ContactSyncPreview(
            total_contacts=len(persons),
            contacts_with_email=len(persons),
            message=f'{len(persons):,} person(s) in Pipedrive.',
        )

    def fetch_contacts_page(
        self,
        connection: Connection,
        *,
        cursor: str | None = None,
        since: datetime | None = None,
        limit: int = 100,
    ) -> ContactPage:
        integration, access_token, err = self._access_token(connection)
        if err or not access_token or integration is None:
            return ContactPage(records=[], error=err or 'Could not get access token')

        start = int(cursor or 0)
        persons, has_more = pipedrive_service.fetch_persons_page(
            integration,
            access_token,
            start=start,
            limit=limit,
        )
        records = []
        for raw in persons:
            contact = self.normalize_contact(raw)
            if contact:
                records.append(contact)

        next_cursor = str(start + limit) if has_more else None
        return ContactPage(
            records=records,
            next_cursor=next_cursor,
            has_more=has_more,
        )

    def build_upsert_hook(self, connection: Connection):
        """
        After each page, read the event fields and job title back onto the
        synced leads. The job title needs no provisioned field - Pipedrive's
        own one is read when there is no map yet.
        """
        field_map = crm_fields.stored_field_map(connection, pipedrive_fields.CONFIG_KEY)
        return crm_fields.build_sync_hook(
            lambda raw: pipedrive_fields.extract_custom_values(raw, field_map), 'Pipedrive'
        )

    def normalize_contact(self, raw: dict) -> CanonicalContact | None:
        crm_id = str(raw.get('id') or '').strip()
        if not crm_id:
            return None
        email = pipedrive_service._person_email(raw)
        name = (raw.get('name') or '').strip()
        if not name and not email:
            return None
        name_parts = name.split(' ', 1) if name else ['', '']
        first = name_parts[0]
        last = name_parts[1] if len(name_parts) > 1 else ''
        im_entries = raw.get('im') or []
        linkedin_url = ''
        if isinstance(im_entries, list):
            for im in im_entries:
                if (
                    isinstance(im, dict)
                    and (im.get('label') or '').lower() == 'linkedin'
                    and im.get('value')
                ):
                    linkedin_url = im['value']
                    break
        return CanonicalContact(
            crm_id=crm_id,
            email=email,
            first_name=first,
            last_name=last,
            display_name=name or email,
            phone=pipedrive_service._person_phone(raw),
            company=pipedrive_service._person_company(raw),
            crm_object_type='person',
            raw=raw,
        )
