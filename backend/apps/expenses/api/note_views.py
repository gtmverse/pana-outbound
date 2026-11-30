from apps.expenses.models import Budget, Expense
from apps.expenses.models.note import BudgetNote, ExpenseNote
from common.note_api import ModuleNoteDetailView, ModuleNoteListCreateView
from common.note_mentions import (
    BUDGET_NOTE_ATTACHMENT_MODULE,
    EXPENSE_NOTE_ATTACHMENT_MODULE,
    emit_budget_note_mentioned,
    emit_expense_note_mentioned,
)


class ExpenseNoteListCreateView(ModuleNoteListCreateView):
    """GET/POST /v1/{workspace_id}/expenses/items/{expense_id}/notes/"""

    permission_module = "expense"
    note_model = ExpenseNote
    parent_model = Expense
    parent_kwarg = "expense_id"
    parent_fk_name = "expense"
    attachment_module = EXPENSE_NOTE_ATTACHMENT_MODULE
    emit_mentions = staticmethod(emit_expense_note_mentioned)
    emit_parent_kwarg = "expense"


class ExpenseNoteDetailView(ModuleNoteDetailView):
    """DELETE /v1/{workspace_id}/expenses/items/{expense_id}/notes/{note_id}/"""

    permission_module = "expense"
    note_model = ExpenseNote
    parent_model = Expense
    parent_kwarg = "expense_id"
    parent_fk_name = "expense"
    attachment_module = EXPENSE_NOTE_ATTACHMENT_MODULE


class BudgetNoteListCreateView(ModuleNoteListCreateView):
    """GET/POST /v1/{workspace_id}/expenses/budgets/{budget_id}/notes/"""

    permission_module = "budget"
    note_model = BudgetNote
    parent_model = Budget
    parent_kwarg = "budget_id"
    parent_fk_name = "budget"
    attachment_module = BUDGET_NOTE_ATTACHMENT_MODULE
    emit_mentions = staticmethod(emit_budget_note_mentioned)
    emit_parent_kwarg = "budget"


class BudgetNoteDetailView(ModuleNoteDetailView):
    """DELETE /v1/{workspace_id}/expenses/budgets/{budget_id}/notes/{note_id}/"""

    permission_module = "budget"
    note_model = BudgetNote
    parent_model = Budget
    parent_kwarg = "budget_id"
    parent_fk_name = "budget"
    attachment_module = BUDGET_NOTE_ATTACHMENT_MODULE
