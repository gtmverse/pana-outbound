"""Celery tasks for users app."""

from celery import shared_task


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
