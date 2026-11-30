from django.db.models.signals import post_delete, post_save
from django.dispatch import receiver

from apps.workspaces.models import Workspace

from .models.budget import Budget
from .models.expense import Expense, ExpenseStatus
from .services.currency_aggregation import (
    build_unconverted_metadata,
    sum_amount_base,
)


@receiver(post_save, sender=Workspace)
def seed_default_expense_categories(sender, instance, created, **kwargs):
    if not created:
        return
    from .services.default_expense_categories import ensure_default_expense_categories

    ensure_default_expense_categories(instance)


def _update_budget_stats(event):
    if not event:
        return

    try:
        budget = Budget.objects.filter(event=event).first()
        if not budget:
            return

        workspace_id = str(event.workspace_id)
        expenses = Expense.objects.filter(event=event)

        budget.total_spent = sum_amount_base(
            expenses,
            ExpenseStatus.APPROVED,
            workspace_id=workspace_id,
        )
        budget.total_committed = sum_amount_base(
            expenses,
            ExpenseStatus.PENDING,
            workspace_id=workspace_id,
        )
        unconverted = build_unconverted_metadata(
            expenses,
            ExpenseStatus.APPROVED,
            workspace_id=workspace_id,
        )
        budget.has_unconverted = unconverted["has_unconverted"]
        budget.save(
            update_fields=[
                "total_spent",
                "total_committed",
                "has_unconverted",
                "updated_at",
            ]
        )
    except Exception as e:
        print(f"Error updating budget stats: {e}")


@receiver(post_save, sender=Expense)
def handle_expense_save(sender, instance, **kwargs):
    if instance.event:
        _update_budget_stats(instance.event)
    if instance.workspace_id:
        _invalidate_event_list_cache(instance.workspace_id)


@receiver(post_delete, sender=Expense)
def handle_expense_delete(sender, instance, **kwargs):
    if instance.event:
        _update_budget_stats(instance.event)
    if instance.workspace_id:
        _invalidate_event_list_cache(instance.workspace_id)


def _invalidate_event_list_cache(workspace_id) -> None:
    try:
        from apps.events.services.list_cache import (
            invalidate_workspace_active_events_cache,
        )

        invalidate_workspace_active_events_cache(workspace_id)
    except Exception:
        pass


@receiver(post_save, sender=Budget)
def handle_budget_save(sender, instance, **kwargs):
    if instance.workspace_id:
        _invalidate_event_list_cache(instance.workspace_id)


@receiver(post_delete, sender=Budget)
def handle_budget_delete(sender, instance, **kwargs):
    if instance.workspace_id:
        _invalidate_event_list_cache(instance.workspace_id)
