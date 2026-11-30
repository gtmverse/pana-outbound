"""Canonical CRM contact types used by the unified sync engine."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from typing import Any


@dataclass
class CanonicalContact:
    """Provider-agnostic contact shape for upsert into Lead/Person."""

    crm_id: str
    email: str = ''
    first_name: str = ''
    last_name: str = ''
    display_name: str = ''
    phone: str = ''
    company: str = ''
    job_title: str = ''
    country: str = ''
    city: str = ''
    website: str = ''
    linkedin_url: str = ''
    crm_object_type: str = 'contact'
    modified_at: datetime | None = None
    raw: dict[str, Any] = field(default_factory=dict)

    @property
    def normalized_email(self) -> str:
        return (self.email or '').strip().lower()


@dataclass
class ContactPage:
    """One page of contacts from a CRM provider."""

    records: list[CanonicalContact]
    next_cursor: str | None = None
    has_more: bool = False
    error: str | None = None


@dataclass
class UpsertBatchResult:
    created: int = 0
    updated: int = 0
    skipped: int = 0
    failed: int = 0
    errors: list[str] = field(default_factory=list)

    def merge(self, other: UpsertBatchResult) -> None:
        self.created += other.created
        self.updated += other.updated
        self.skipped += other.skipped
        self.failed += other.failed
        self.errors.extend(other.errors)


@dataclass
class ContactSyncPreview:
    """CRM contact availability before starting a sync."""

    total_contacts: int | None = None
    contacts_with_email: int | None = None
    estimate: bool = False
    message: str = ''
    breakdown: dict[str, int] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            'total_contacts': self.total_contacts,
            'contacts_with_email': self.contacts_with_email,
            'estimate': self.estimate,
            'message': self.message,
            'breakdown': self.breakdown,
        }


@dataclass
class SyncRunResult:
    sync_run_id: str
    status: str
    created: int = 0
    updated: int = 0
    skipped: int = 0
    failed: int = 0
    processed: int = 0
    errors: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            'sync_run_id': self.sync_run_id,
            'status': self.status,
            'created': self.created,
            'updated': self.updated,
            'skipped': self.skipped,
            'failed': self.failed,
            'processed': self.processed,
            'errors': self.errors,
        }
