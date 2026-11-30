"""Celery tasks for users app."""

from celery import shared_task


@shared_task(bind=True, max_retries=3, default_retry_delay=120)
def send_connection_follow_up_email_task(self, lead_id: str):
    """
    Send one connection follow-up email to the lead (Resend).
    Returns ok=False only when Resend raised; Celery may retry.
    """
    from apps.users.services.connection_follow_up_email import (
        send_connection_follow_up_for_lead,
    )

    ok, err = send_connection_follow_up_for_lead(lead_id)
    if ok:
        return {"ok": True}
    raise self.retry(exc=Exception(err or "send failed"))


@shared_task(name='apps.users.tasks.process_due_account_deletions')
def process_due_account_deletions_task():
    """Execute account deletions whose grace period has elapsed."""
    from apps.users.services.account_deletion import process_due_account_deletions
    return process_due_account_deletions()


@shared_task(name='apps.users.tasks.execute_account_deletion')
def execute_account_deletion_task(user_id: str):
    """Execute a single scheduled account deletion."""
    from apps.users.services.account_deletion import execute_account_deletion
    return {'ok': execute_account_deletion(user_id)}
