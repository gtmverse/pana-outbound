"""Unified connection sync via platform API + Celery helpers."""

from __future__ import annotations

import logging

from celery import shared_task
from django.contrib.auth import get_user_model

logger = logging.getLogger(__name__)
User = get_user_model()


@shared_task(name='integrations.sync_hubspot_contacts_auto')
def sync_hubspot_contacts_auto():
    """
    Periodic task: sync HubSpot contacts to leads for workspaces with auto-sync configured.
    """
    from apps.integrations.services.credential_resolver import iter_hubspot_auto_sync_targets
    from apps.integrations.services.crm_sync.engine import start_crm_contact_sync
    from apps.integrations.models import Connection, ConnectionStatus

    for target in iter_hubspot_auto_sync_targets():
        try:
            connection = Connection.objects.filter(
                workspace_id=target.workspace_id,
                provider_key='hubspot',
                status=ConnectionStatus.CONNECTED,
            ).first()
            if not connection:
                logger.warning(
                    'HubSpot auto-sync skipped — no active connection workspace=%s',
                    target.workspace_id,
                )
                continue
            result = start_crm_contact_sync(
                connection,
                target.user,
                {'event_id': target.event_id, 'incremental': True},
                queue=False,
            )
            logger.info(
                'HubSpot auto-sync workspace=%s event=%s created=%s updated=%s status=%s',
                target.workspace_id,
                target.event_id,
                result.get('created', 0),
                result.get('updated', 0),
                result.get('status'),
            )
            if result.get('errors'):
                logger.warning(
                    'HubSpot auto-sync workspace=%s errors=%s',
                    target.workspace_id,
                    result['errors'],
                )
        except Exception:
            logger.exception(
                'HubSpot auto-sync failed workspace=%s',
                target.workspace_id,
            )


@shared_task(name='integrations.verify_chili_piper_connections')
def verify_chili_piper_connections():
    """
    Daily: health-ping every connected Chili Piper key. Only a 401 marks a
    connection invalid; outages and timeouts leave it connected.
    """
    from apps.integrations.models import Connection, ConnectionStatus
    from apps.integrations.services import chili_piper_service

    valid = invalid = failed = 0
    for connection in Connection.objects.filter(
        provider_key=chili_piper_service.PROVIDER_KEY,
        status=ConnectionStatus.CONNECTED,
    ).iterator():
        try:
            if chili_piper_service.verify(connection):
                valid += 1
            else:
                invalid += 1
                logger.warning(
                    'Chili Piper key invalid workspace=%s connection=%s',
                    connection.workspace_id,
                    connection.id,
                )
        except Exception:
            failed += 1
            logger.exception(
                'Chili Piper verify failed workspace=%s connection=%s',
                connection.workspace_id,
                connection.id,
            )
    logger.info('Chili Piper verify: valid=%s invalid=%s failed=%s', valid, invalid, failed)
    return {'valid': valid, 'invalid': invalid, 'failed': failed}


@shared_task(name='integrations.sync_attio_contacts_auto')
def sync_attio_contacts_auto():
    """
    Periodic task: sync Attio contacts to leads for workspaces with auto-sync configured.
    """
    from django.db import transaction

    from apps.integrations.services.credential_resolver import iter_attio_auto_sync_targets
    from apps.integrations.services import attio_service

    for target in iter_attio_auto_sync_targets():
        try:
            with transaction.atomic():
                result = attio_service.sync_contacts_to_leads(
                    workspace_id=str(target.workspace_id),
                    event_id=target.event_id,
                    user=target.user,
                )
            logger.info(
                'Attio auto-sync workspace=%s event=%s created=%s updated=%s',
                target.workspace_id,
                target.event_id,
                result.get('created', 0),
                result.get('updated', 0),
            )
            if result.get('errors'):
                logger.warning(
                    'Attio auto-sync workspace=%s errors=%s',
                    target.workspace_id,
                    result['errors'],
                )
        except Exception:
            logger.exception(
                'Attio auto-sync failed workspace=%s',
                target.workspace_id,
            )


@shared_task(name='integrations.sync_zoho_crm_contacts_auto')
def sync_zoho_crm_contacts_auto():
    """
    Periodic task: sync Zoho CRM contacts to leads for workspaces with auto-sync configured.
    """
    from django.db import transaction

    from apps.integrations.services.credential_resolver import iter_zoho_crm_auto_sync_targets
    from apps.integrations.services import zohocrmservice

    for target in iter_zoho_crm_auto_sync_targets():
        try:
            with transaction.atomic():
                result = zohocrmservice.sync_contacts_to_leads(
                    workspace_id=str(target.workspace_id),
                    event_id=target.event_id,
                    user=target.user,
                )
            logger.info(
                'Zoho CRM auto-sync workspace=%s event=%s created=%s updated=%s',
                target.workspace_id,
                target.event_id,
                result.get('created', 0),
                result.get('updated', 0),
            )
            if result.get('errors'):
                logger.warning(
                    'Zoho CRM auto-sync workspace=%s errors=%s',
                    target.workspace_id,
                    result['errors'],
                )
        except Exception:
            logger.exception(
                'Zoho CRM auto-sync failed workspace=%s',
                target.workspace_id,
            )


@shared_task(name='integrations.renew_zoho_crm_webhooks')
def renew_zoho_crm_webhooks():
    """
    Periodic task: Zoho watch channels expire, so push the expiry of every
    connected workspace's channel forward before it runs out. Without this,
    live Zoho updates stop a day after the webhook was registered.
    """
    from apps.integrations.models import Connection, ConnectionStatus
    from apps.integrations.services import zohocrmservice
    from apps.integrations.services.credential_resolver import ZohoCRMOAuthAdapter

    connections = Connection.objects.filter(provider_key='zoho-crm', status=ConnectionStatus.CONNECTED)
    for connection in connections:
        if not (connection.config or {}).get(zohocrmservice.CONFIG_CHANNEL_ID):
            continue
        if not zohocrmservice.channel_needs_renewal(connection):
            continue
        try:
            ok, err = zohocrmservice.renew_webhook(ZohoCRMOAuthAdapter(connection))
            if not ok:
                logger.warning('Zoho webhook renewal failed workspace=%s: %s', connection.workspace_id, err)
        except Exception:
            logger.exception('Zoho webhook renewal failed workspace=%s', connection.workspace_id)


@shared_task(name='integrations.sync_microsoft_dynamics_365_contacts_auto')
def sync_microsoft_dynamics_365_contacts_auto():
    """
    Periodic task: sync Microsoft Dynamics 365 contacts to leads for workspaces with auto-sync configured.
    """
    from django.db import transaction

    from apps.integrations.services.credential_resolver import iter_microsoft_dynamics_365_auto_sync_targets
    from apps.integrations.services import microsoft_dynamics_365_service

    for target in iter_microsoft_dynamics_365_auto_sync_targets():
        try:
            with transaction.atomic():
                result = microsoft_dynamics_365_service.sync_contacts_to_leads(
                    workspace_id=str(target.workspace_id),
                    event_id=target.event_id,
                    user=target.user,
                )
            logger.info(
                'Microsoft Dynamics 365 auto-sync workspace=%s event=%s created=%s updated=%s',
                target.workspace_id,
                target.event_id,
                result.get('created', 0),
                result.get('updated', 0),
            )
            if result.get('errors'):
                logger.warning(
                    'Microsoft Dynamics 365 auto-sync workspace=%s errors=%s',
                    target.workspace_id,
                    result['errors'],
                )
        except Exception:
            logger.exception(
                'Microsoft Dynamics 365 auto-sync failed workspace=%s',
                target.workspace_id,
            )



@shared_task(
    bind=True,
    max_retries=3,
    default_retry_delay=30,
    autoretry_for=(Exception,),
    retry_backoff=True,
    name='integrations.run_crm_sync_run',
)
def run_crm_sync_run_task(self, sync_run_id: str):
    """Background worker for a single CRM SyncRun."""
    from apps.integrations.services.crm_sync.engine import run_sync_run

    try:
        run_sync_run(sync_run_id)
    except Exception as exc:
        logger.exception('CRM sync run task failed id=%s', sync_run_id)
        raise


@shared_task(
    bind=True,
    max_retries=3,
    default_retry_delay=30,
    autoretry_for=(Exception,),
    retry_backoff=True,
)
def sync_connection_task(self, connection_id: str, user_id: str, body: dict | None = None):
    """Background sync for POST /integrations/connections/{id}/sync/."""
    from apps.integrations.models import Connection, ConnectionStatus
    from apps.integrations.services.sync_engine import sync_connection

    connection = Connection.objects.filter(id=connection_id).first()
    if not connection or connection.status != ConnectionStatus.CONNECTED:
        logger.info('sync_connection_task skipped — connection %s not active', connection_id)
        return

    user = User.objects.filter(id=user_id).first()
    if not user:
        logger.warning('sync_connection_task user %s not found', user_id)
        return

    try:
        sync_connection(connection, user, body or {})
    except Exception as exc:
        connection.last_error = str(exc)[:2000]
        connection.save(update_fields=['last_error', 'updated_at'])
        raise


@shared_task(
    bind=True,
    max_retries=3,
    default_retry_delay=15,
    autoretry_for=(Exception,),
    retry_backoff=True,
)
def process_integration_webhook(
    self,
    provider_key: str,
    workspace_id: str | None,
    connection_id: str | None,
    payload_json: str,
    claimed_keys: list[str],
):
    """Process a claimed inbound webhook asynchronously."""
    import json

    from apps.integrations.models import Connection
    from apps.integrations.providers.loader import get_connector
    from apps.integrations.services.webhook_idempotency import release_webhook_events

    payload = json.loads(payload_json)
    connector = get_connector(provider_key)
    if connector is None:
        return

    connection = None
    if connection_id:
        connection = Connection.objects.filter(id=connection_id).first()

    claimed = [(key, '') for key in claimed_keys]

    try:
        if workspace_id is None and hasattr(connector, 'handle_global_webhook_payload'):
            connector.handle_global_webhook_payload(payload)
        elif provider_key == 'salesforce':
            connector.handle_webhook(connection, payload)
        else:
            connector.handle_webhook(connection, payload)
    except Exception:
        release_webhook_events(claimed)
        raise
