import random
from datetime import date
from typing import Any
from uuid import UUID

from django.db import transaction
from django.db.models import F

from apps.linkedin_campaigns.models import (
    LinkedInSequence,
    LinkedInConnection,
    LinkedInConnectionStatus,
)


def normalize_connection_pool(raw: Any) -> list[dict]:
    if not isinstance(raw, list):
        return []
    out: list[dict] = []
    seen: set[str] = set()
    for item in raw:
        if not isinstance(item, dict):
            continue
        connection_id = str(item.get('connection_id') or item.get('id') or '').strip()
        if not connection_id or connection_id in seen:
            continue
        try:
            UUID(connection_id)
        except (TypeError, ValueError):
            continue
        try:
            weight = int(item.get('weight', 1))
        except (TypeError, ValueError):
            weight = 1
        if weight < 1:
            weight = 1
        if weight > 1000:
            weight = 1000
        seen.add(connection_id)
        out.append({'connection_id': connection_id, 'weight': weight})
    return out


def validate_connection_pool_for_workspace(
    workspace_id,
    raw: Any,
) -> list[dict]:
    pool = normalize_connection_pool(raw)
    if not pool:
        return []
    ids = [entry['connection_id'] for entry in pool]
    found = {
        str(pk): True
        for pk in LinkedInConnection.objects.filter(
            workspace_id=workspace_id,
            id__in=ids,
        )
        .exclude(status=LinkedInConnectionStatus.DISCONNECTED)
        .values_list('id', flat=True)
    }
    missing = [cid for cid in ids if cid not in found]
    if missing:
        raise ValueError(f'Unknown or disconnected LinkedIn connection(s): {", ".join(missing)}')
    return pool


def has_connections(*, sender_pool=None, sender_connection_id=None) -> bool:
    return bool(normalize_connection_pool(sender_pool)) or bool(sender_connection_id)


def sequence_has_connections(sequence: LinkedInSequence) -> bool:
    return has_connections(
        sender_pool=sequence.sender_pool,
        sender_connection_id=sequence.sender_connection_id,
    )


def primary_connection_id_from_pool(pool: list[dict]) -> str | None:
    if not pool:
        return None
    return max(pool, key=lambda e: e['weight'])['connection_id']


def sync_primary_connection_fields(instance, pool) -> None:
    normalized = normalize_connection_pool(
        pool if pool is not None else getattr(instance, 'sender_pool', None)
    )
    primary_id = primary_connection_id_from_pool(normalized)
    update_fields = []
    if instance.sender_pool != normalized:
        instance.sender_pool = normalized
        update_fields.append('sender_pool')
    if primary_id:
        if str(instance.sender_connection_id or '') != primary_id:
            instance.sender_connection_id = primary_id
            update_fields.append('sender_connection')
    elif instance.sender_connection_id is not None:
        instance.sender_connection_id = None
        update_fields.append('sender_connection')
    if update_fields:
        update_fields.append('updated_at')
        instance.save(update_fields=update_fields)



ACTION_TYPE_GROUPS: dict[str, list[str]] = {
    'direct_message': ['direct_message', 'message'],
    'connection_request': ['connection_request', 'invite'],
    'inmail': ['inmail'],
}

_LIMIT_COUNT_FIELDS: dict[str, tuple[str, str]] = {
    'direct_message': ('message_daily_limit', 'message_daily_send_count'),
    'connection_request': ('connection_request_daily_limit', 'connection_request_daily_send_count'),
    'inmail': ('inmail_daily_limit', 'inmail_daily_send_count'),
}

DAILY_COUNT_FIELDS = [
    'daily_send_count',
    'message_daily_send_count',
    'connection_request_daily_send_count',
    'inmail_daily_send_count',
    'connection_request_note_daily_send_count',
]

NOTE_LIMIT_FIELD = 'connection_request_note_daily_limit'
NOTE_COUNT_FIELD = 'connection_request_note_daily_send_count'


def normalize_action_type(action_type: str | None) -> str:
    if not action_type:
        return 'other'
    raw = str(action_type).lower()
    for bucket, aliases in ACTION_TYPE_GROUPS.items():
        if raw in aliases:
            return bucket
    return 'other'


def raw_action_types_for(bucket: str) -> list[str]:
    return ACTION_TYPE_GROUPS.get(bucket, [bucket])


def _limit_count_fields(action_type: str | None) -> tuple[str, str]:
    bucket = normalize_action_type(action_type)
    return _LIMIT_COUNT_FIELDS.get(bucket, ('daily_send_limit', 'daily_send_count'))


def get_account_action_daily_limit(connection: LinkedInConnection, action_type: str | None) -> int:
    limit_field, _ = _limit_count_fields(action_type)
    return getattr(connection, limit_field, None) or 1


def account_action_capacity_remaining(connection: LinkedInConnection, action_type: str | None = None) -> int:
    _reset_counters_if_new_day(connection, date.today())
    limit_field, count_field = _limit_count_fields(action_type)
    return max(0, (getattr(connection, limit_field, 0) or 0) - (getattr(connection, count_field, 0) or 0))


def get_account_action_daily_count(connection: LinkedInConnection, action_type: str | None) -> int:
    _, count_field = _limit_count_fields(action_type)
    return getattr(connection, count_field, 0) or 0


def _reset_counters_if_new_day(conn: LinkedInConnection, today: date) -> bool:
    if conn.daily_send_reset_at == today:
        return False
    LinkedInConnection.objects.filter(pk=conn.pk).update(
        daily_send_reset_at=today,
        **{f: 0 for f in DAILY_COUNT_FIELDS},
    )
    for f in DAILY_COUNT_FIELDS:
        setattr(conn, f, 0)
    conn.daily_send_reset_at = today
    return True


def check_linkedin_send_limit(connection: LinkedInConnection, action_type: str | None = None) -> bool:
    today = date.today()
    _reset_counters_if_new_day(connection, today)
    limit_field, count_field = _limit_count_fields(action_type)
    return getattr(connection, count_field) >= getattr(connection, limit_field)


def _atomic_reserve(connection_id, limit_field: str, count_field: str) -> bool:
    today = date.today()
    with transaction.atomic():
        conn = LinkedInConnection.objects.select_for_update().get(pk=connection_id)
        _reset_counters_if_new_day(conn, today)
        if getattr(conn, count_field) >= getattr(conn, limit_field):
            return False
        LinkedInConnection.objects.filter(pk=connection_id).update(
            **{count_field: F(count_field) + 1},
        )
    return True


def _atomic_release(connection_id, count_field: str) -> None:
    with transaction.atomic():
        conn = LinkedInConnection.objects.select_for_update().get(pk=connection_id)
        if getattr(conn, count_field) > 0:
            LinkedInConnection.objects.filter(pk=connection_id).update(
                **{count_field: F(count_field) - 1},
            )


def atomic_increment_connection_send_count(connection_id, action_type: str | None = None) -> bool:
    limit_field, count_field = _limit_count_fields(action_type)
    return _atomic_reserve(connection_id, limit_field, count_field)


def release_linkedin_send_capacity(connection_id, action_type: str | None = None) -> None:
    _, count_field = _limit_count_fields(action_type)
    _atomic_release(connection_id, count_field)



def get_account_note_daily_limit(connection: LinkedInConnection) -> int:
    value = getattr(connection, NOTE_LIMIT_FIELD, None)
    return 0 if value is None else value


def get_account_note_daily_count(connection: LinkedInConnection) -> int:
    return getattr(connection, NOTE_COUNT_FIELD, 0) or 0


def account_note_capacity_remaining(connection: LinkedInConnection) -> int:
    _reset_counters_if_new_day(connection, date.today())
    return max(0, get_account_note_daily_limit(connection) - get_account_note_daily_count(connection))


def atomic_reserve_connection_note(connection_id) -> bool:
    return _atomic_reserve(connection_id, NOTE_LIMIT_FIELD, NOTE_COUNT_FIELD)


def release_connection_note_capacity(connection_id) -> None:
    _atomic_release(connection_id, NOTE_COUNT_FIELD)


def check_sequence_daily_limit(sequence: LinkedInSequence) -> bool:
    today = date.today()
    seq = LinkedInSequence.objects.filter(pk=sequence.pk).values(
        'daily_send_count', 'daily_send_reset_at', 'daily_limit'
    ).first()
    if seq is None:
        return True

    if seq['daily_send_reset_at'] != today:
        LinkedInSequence.objects.filter(pk=sequence.pk).update(
            daily_send_count=0,
            daily_send_reset_at=today,
        )
        return False

    return seq['daily_send_count'] >= seq['daily_limit']


def release_sequence_send_capacity(sequence_id) -> None:
    with transaction.atomic():
        seq = LinkedInSequence.objects.select_for_update().get(pk=sequence_id)
        if seq.daily_send_count > 0:
            LinkedInSequence.objects.filter(pk=sequence_id).update(
                daily_send_count=F('daily_send_count') - 1,
            )


def atomic_increment_sequence_send_count(sequence_id) -> bool:
    today = date.today()
    with transaction.atomic():
        seq = LinkedInSequence.objects.select_for_update().get(pk=sequence_id)
        if seq.daily_send_reset_at != today:
            LinkedInSequence.objects.filter(pk=sequence_id).update(
                daily_send_count=0, daily_send_reset_at=today,
            )
            seq.daily_send_count = 0
            seq.daily_send_reset_at = today
        if seq.daily_send_count >= seq.daily_limit:
            return False
        LinkedInSequence.objects.filter(pk=sequence_id).update(
            daily_send_count=F('daily_send_count') + 1,
        )
    return True



def resolve_weighted_connection(
    *,
    workspace_id,
    sender_pool=None,
    sender_connection_id=None,
    sender_connection=None,
    allow_over_limit_fallback: bool = True,
) -> LinkedInConnection | None:
    pool = normalize_connection_pool(sender_pool)
    fallback_id = sender_connection_id or (
        str(sender_connection.id) if sender_connection is not None else None
    )
    if not pool and fallback_id:
        pool = [{'connection_id': str(fallback_id), 'weight': 1}]
    if not pool:
        return None

    ids = [e['connection_id'] for e in pool]
    weight_by_id = {e['connection_id']: e['weight'] for e in pool}
    connections = {
        str(c.id): c
        for c in LinkedInConnection.objects.filter(
            workspace_id=workspace_id,
            id__in=ids,
            status=LinkedInConnectionStatus.CONNECTED,
        )
    }

    eligible: list[tuple[LinkedInConnection, int]] = []
    for cid, weight in weight_by_id.items():
        conn = connections.get(cid)
        if not conn:
            continue
        if check_linkedin_send_limit(conn):
            continue
        eligible.append((conn, weight))

    if not eligible:
        if not allow_over_limit_fallback:
            return None
        for cid in ids:
            conn = connections.get(cid)
            if conn:
                return conn
        if sender_connection is not None:
            return sender_connection
        if fallback_id and fallback_id in connections:
            return connections[fallback_id]
        return None

    total = sum(w for _, w in eligible)
    pick = random.uniform(0, total)
    cursor = 0.0
    for conn, weight in eligible:
        cursor += weight
        if pick <= cursor:
            return conn
    return eligible[-1][0]


def resolve_sequence_connection(sequence: LinkedInSequence) -> LinkedInConnection | None:
    conn = resolve_weighted_connection(
        workspace_id=sequence.workspace_id,
        sender_pool=sequence.sender_pool,
        sender_connection_id=sequence.sender_connection_id,
        sender_connection=sequence.sender_connection,
    )
    if not conn:
        conn = (
            LinkedInConnection.objects.filter(
                workspace_id=sequence.workspace_id,
                status=LinkedInConnectionStatus.CONNECTED,
            )
            .order_by('-is_default', '-updated_at')
            .first()
        )
    return conn


def distribute_leads_to_accounts(
    leads: list,
    connections: list[LinkedInConnection],
) -> list[tuple[Any, LinkedInConnection | None]]:
    if not leads:
        return []
    if not connections:
        return [(l, None) for l in leads]

    n_conn = len(connections)
    assignments = []
    for i, lead in enumerate(leads):
        conn = connections[i % n_conn]
        assignments.append((lead, conn))
    return assignments

