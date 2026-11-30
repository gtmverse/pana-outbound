"""Unified CRM contact sync platform."""

from apps.integrations.services.crm_sync.engine import run_sync_run, start_crm_contact_sync
from apps.integrations.services.crm_sync.registry import get_crm_sync_adapter, supports_crm_contact_sync

__all__ = [
    'get_crm_sync_adapter',
    'supports_crm_contact_sync',
    'run_sync_run',
    'start_crm_contact_sync',
]
