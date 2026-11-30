"""Re-entrancy guard for bulk CRM contact sync."""

from __future__ import annotations

import threading
from contextlib import contextmanager

_processing = threading.local()


def is_syncing_contacts() -> bool:
    return bool(getattr(_processing, 'active', False))


@contextmanager
def crm_sync_guard():
    _processing.active = True
    try:
        yield
    finally:
        _processing.active = False
