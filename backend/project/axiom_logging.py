"""Best-effort Axiom log shipping. Failures never propagate into the app."""

from __future__ import annotations

import logging
import os


def resolve_service_name() -> str:
    for key in ("AXIOM_SERVICE", "RAILWAY_SERVICE_NAME", "RENDER_SERVICE_NAME"):
        value = (os.environ.get(key) or "").strip()
        if value:
            return value
    return "unknown"


class SafeAxiomHandler(logging.Handler):
    """
    Optional Axiom ingest handler.

    Instantiation and emit() never raise. Missing token/dataset, a missing
    axiom-py install, or a network/API failure all become no-ops so Django
    and Celery keep working.
    """

    def __init__(self, level=logging.NOTSET):
        super().__init__(level=level)
        self._handler = None
        token = (os.environ.get("AXIOM_TOKEN") or "").strip()
        dataset = (os.environ.get("AXIOM_DATASET") or "").strip()
        if not token or not dataset:
            return
        try:
            import axiom_py
            from axiom_py.logging import AxiomHandler

            kwargs = {"token": token}
            org_id = (os.environ.get("AXIOM_ORG_ID") or "").strip()
            if org_id:
                kwargs["org_id"] = org_id
            url = (os.environ.get("AXIOM_URL") or "").strip()
            if url:
                kwargs["url"] = url

            try:
                client = axiom_py.Client(**kwargs)
            except TypeError:
                client = axiom_py.Client(token)

            inner = AxiomHandler(client, dataset)
            inner.setLevel(self.level)
            self._handler = inner
        except Exception:
            self._handler = None

    def emit(self, record: logging.LogRecord) -> None:
        if self._handler is None:
            return
        try:
            if not getattr(record, "service", None):
                record.service = resolve_service_name()
            self._handler.emit(record)
        except Exception:
            pass

    def flush(self) -> None:
        try:
            if self._handler is not None:
                self._handler.flush()
        except Exception:
            pass

    def close(self) -> None:
        try:
            if self._handler is not None:
                self._handler.close()
        except Exception:
            pass
        super().close()
