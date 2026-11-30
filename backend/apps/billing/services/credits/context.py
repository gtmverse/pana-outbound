from __future__ import annotations

from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass
from typing import Iterator


@dataclass(frozen=True)
class CreditsContext:
    workspace_id: str | None = None
    user_id: str | None = None
    feature: str = ''
    reference_type: str = ''
    reference_id: str = ''


_credits_context: ContextVar[CreditsContext] = ContextVar(
    'credits_context',
    default=CreditsContext(),
)


def get_credits_context() -> CreditsContext:
    return _credits_context.get()


@contextmanager
def credits_scope(
    *,
    workspace_id=None,
    user_id=None,
    feature: str = '',
    reference_type: str = '',
    reference_id: str = '',
) -> Iterator[CreditsContext]:
    """Bind workspace/feature metadata for nested facade record_usage calls."""
    current = get_credits_context()
    ctx = CreditsContext(
        workspace_id=str(workspace_id) if workspace_id else current.workspace_id,
        user_id=str(user_id) if user_id else current.user_id,
        feature=feature or current.feature,
        reference_type=reference_type or current.reference_type,
        reference_id=str(reference_id) if reference_id else current.reference_id,
    )
    token = _credits_context.set(ctx)
    try:
        yield ctx
    finally:
        _credits_context.reset(token)
