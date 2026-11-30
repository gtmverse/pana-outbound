"""CRM sync adapter protocol — one implementation per provider."""

from __future__ import annotations

from abc import ABC, abstractmethod
from datetime import datetime

from apps.integrations.models import Connection
from apps.integrations.services.crm_sync.types import CanonicalContact, ContactPage, ContactSyncPreview


class CrmSyncAdapter(ABC):
    """Fetch and normalize contacts from a single CRM provider."""

    provider_key: str

    @abstractmethod
    def fetch_contacts_page(
        self,
        connection: Connection,
        *,
        cursor: str | None = None,
        since: datetime | None = None,
        limit: int = 100,
    ) -> ContactPage:
        """Return one page of contacts. cursor is opaque (provider-specific)."""

    @abstractmethod
    def normalize_contact(self, raw: dict) -> CanonicalContact | None:
        """Map a provider record to CanonicalContact, or None to skip."""

    def supports_incremental(self) -> bool:
        return False

    def default_page_size(self) -> int:
        return 100

    def build_upsert_hook(self, connection: Connection):
        """
        Optional callable run after each upserted page with the
        [(lead, CanonicalContact)] pairs, for provider-specific fields.
        Returns None when the provider has nothing extra to apply.
        """
        return None

    def preview_contact_sync(self, connection: Connection) -> ContactSyncPreview:
        """Return how many contacts are available in the CRM (best effort)."""
        return ContactSyncPreview(
            message='Contact count is not available for this integration.',
        )
