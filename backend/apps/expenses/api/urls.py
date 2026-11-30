from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .views import (
    ExpenseCategoryViewSet,
    InvoiceViewSet,
    ExpenseViewSet,
    ExpenseItemViewSet,
    BudgetViewSet,
    ExchangeRateView,
    ExpenseROIEventView,
    ExpenseROIWorkspaceView,
    ExpenseROINoEventView,
    ExpenseROICategoriesView,
    ExpenseReportPdfView,
    ExpenseExportView,
    ExpenseBulkDeleteView,
    ExpenseBulkApproveView,
    ExpenseBulkRejectView,
    BudgetBulkDeleteView,
)
from .note_views import (
    BudgetNoteDetailView,
    BudgetNoteListCreateView,
    ExpenseNoteDetailView,
    ExpenseNoteListCreateView,
)

router = DefaultRouter()
router.register(r'categories', ExpenseCategoryViewSet, basename='expense-category')
router.register(r'invoices', InvoiceViewSet, basename='invoice')
router.register(r'items', ExpenseViewSet, basename='expense')
router.register(r'budgets', BudgetViewSet, basename='budget')

item_delete_view = ExpenseItemViewSet.as_view({'delete': 'destroy'})

urlpatterns = [
    # Report PDF - must come before router
    path('report/pdf/', ExpenseReportPdfView.as_view(), name='expense-report-pdf'),
    path('export/', ExpenseExportView.as_view(), name='expense-export'),
    path('bulk-delete/', ExpenseBulkDeleteView.as_view(), name='expense-bulk-delete'),
    path('bulk-approve/', ExpenseBulkApproveView.as_view(), name='expense-bulk-approve'),
    path('bulk-reject/', ExpenseBulkRejectView.as_view(), name='expense-bulk-reject'),
    path('budgets/bulk-delete/', BudgetBulkDeleteView.as_view(), name='budget-bulk-delete'),
    path('exchange-rate/', ExchangeRateView.as_view(), name='exchange-rate'),
    # ROI endpoints - must come before router to avoid conflicts
    path('roi/event/<uuid:event_id>/', ExpenseROIEventView.as_view(), name='expense-roi-event'),
    path('roi/workspace/', ExpenseROIWorkspaceView.as_view(), name='expense-roi-workspace'),
    path('roi/no-event/', ExpenseROINoEventView.as_view(), name='expense-roi-no-event'),
    path('roi/general/', ExpenseROINoEventView.as_view(), name='expense-roi-general'),
    path('roi/categories/', ExpenseROICategoriesView.as_view(), name='expense-roi-categories'),
    path(
        'items/<uuid:expense_id>/notes/',
        ExpenseNoteListCreateView.as_view(),
        name='expense-notes',
    ),
    path(
        'items/<uuid:expense_id>/notes/<uuid:note_id>/',
        ExpenseNoteDetailView.as_view(),
        name='expense-note-detail',
    ),
    path(
        'budgets/<uuid:budget_id>/notes/',
        BudgetNoteListCreateView.as_view(),
        name='budget-notes',
    ),
    path(
        'budgets/<uuid:budget_id>/notes/<uuid:note_id>/',
        BudgetNoteDetailView.as_view(),
        name='budget-note-detail',
    ),
    path('', include(router.urls)),
    # DELETE /expenses/{expense_pk}/line-items/{pk}/
    path(
        'items/<uuid:expense_pk>/line-items/<uuid:pk>/',
        item_delete_view,
        name='expense-line-item-delete',
    ),
]
