from django.http import HttpResponse
from datetime import date
from rest_framework import viewsets, permissions, status, filters
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from rest_framework.decorators import action
from rest_framework.views import APIView
from rest_framework.exceptions import ValidationError
from django.shortcuts import get_object_or_404
from django_filters.rest_framework import DjangoFilterBackend
from django.utils import timezone

from ..models import ExpenseCategory, Invoice, Expense, Budget, ExpenseActivity
from ..models.expense import ExpenseStatus, ExpenseItem
from ..services.expense_roi_service import (
    get_event_expense_summary,
    get_workspace_expense_summary,
    get_expenses_without_event_summary,
    get_category_totals,
)
from .serializers import (
    ExpenseCategorySerializer,
    InvoiceSerializer,
    ExpenseSerializer,
    ExpenseActivitySerializer,
    BudgetSerializer,
)
from .filters import ExpenseFilter, BudgetFilter
from apps.workspaces.models import Workspace, WorkspaceMembership
from ..tasks import process_invoice_ocr
from ..services.expense_report_pdf_service import generate_pdf
from ..services.expense_csv_export import build_expenses_csv_response
from ..services.expense_list_queryset import (
    resolve_expenses_export_queryset,
    workspace_expenses_queryset,
)
from ..services.exchange_rate_service import get_rate
from ..services.expense_workflow_service import (
    ExpensePermissionError,
    ExpenseWorkflowError,
    approve_expense,
    reject_expense,
)
from common.mixins import WorkspaceMemberMixin, WorkspaceModulePermissionMixin
from common.permissions_service import require_permission, require_scoped_permission


def _log(expense, user, action, details='', changes=None):
    """Helper to create an ExpenseActivity record."""
    ExpenseActivity.objects.create(
        expense=expense,
        user=user,
        action=action,
        details=details,
        changes=changes or {},
    )

class WorkspaceScopedViewSet(WorkspaceMemberMixin, viewsets.ModelViewSet):
    """Base ViewSet for workspace-scoped models."""
    permission_classes = [permissions.IsAuthenticated]
    filter_backends = [DjangoFilterBackend, filters.SearchFilter, filters.OrderingFilter]
    
    def get_queryset(self):
        workspace_id = self.kwargs.get('workspace_id')
        return self.queryset.filter(workspace_id=workspace_id)
    
    def perform_create(self, serializer):
        workspace_id = self.kwargs.get('workspace_id')
        workspace = get_object_or_404(Workspace, id=workspace_id)
        serializer.save(workspace=workspace)

class ExpenseCategoryViewSet(WorkspaceModulePermissionMixin, WorkspaceScopedViewSet):
    permission_module = 'expense'
    queryset = ExpenseCategory.objects.all()
    serializer_class = ExpenseCategorySerializer
    search_fields = ['name', 'description']
    filterset_fields = ['is_active', 'parent']

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context['workspace_id'] = self.kwargs.get('workspace_id')
        return context

    def create(self, request, *args, **kwargs):
        from django.db import IntegrityError

        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            self.perform_create(serializer)
        except IntegrityError:
            raise ValidationError(
                {
                    "name": [
                        "A category with this name already exists in this workspace."
                    ]
                }
            )
        headers = self.get_success_headers(serializer.data)
        return Response(serializer.data, status=status.HTTP_201_CREATED, headers=headers)


class InvoiceViewSet(WorkspaceModulePermissionMixin, WorkspaceScopedViewSet):
    permission_module = 'expense'
    queryset = Invoice.objects.all()
    serializer_class = InvoiceSerializer
    search_fields = ['vendor_name', 'invoice_number']
    filterset_fields = ['ocr_status', 'manually_reviewed']

    def perform_create(self, serializer):
        workspace_id = self.kwargs.get('workspace_id')
        workspace = get_object_or_404(Workspace, id=workspace_id)
        instance = serializer.save(workspace=workspace, uploaded_by=self.request.user)
        # Trigger OCR processing in background
        process_invoice_ocr.delay(str(instance.id))
        # Log invoice added if already linked to an expense
        if instance.expense_id:
            _log(instance.expense, self.request.user, 'invoice_added',
                 f'Invoice "{instance.invoice_number or instance.id}" added')

    def destroy(self, request, *args, **kwargs):
        """
        Delete an invoice: unlinks it from its expense, deletes the S3 file,
        and removes the linked Attachment record. The post_delete signal handles
        S3 + Attachment cleanup automatically.
        """
        invoice = self.get_object()
        # Log removal before deleting
        if invoice.expense_id:
            _log(invoice.expense, request.user, 'invoice_removed',
                 f'Invoice "{invoice.invoice_number or invoice.id}" removed')
        invoice.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=True, methods=['get'], url_path='ocr-result')
    def ocr_result(self, request, workspace_id=None, pk=None):
        """
        Returns the current OCR status and extracted fields for an invoice.
        The frontend polls this endpoint until ocr_status is 'completed' or 'failed'.
        """
        invoice = self.get_object()
        data = {
            'id': str(invoice.id),
            'ocr_status': invoice.ocr_status,
            'ocr_error': invoice.ocr_error or None,
            'ocr_confidence': invoice.ocr_confidence,
            'vendor_name': invoice.vendor_name,
            'invoice_number': invoice.invoice_number,
            'invoice_date': invoice.invoice_date.isoformat() if invoice.invoice_date else None,
            'total_amount': str(invoice.total_amount) if invoice.total_amount is not None else None,
            'tax_amount': str(invoice.tax_amount) if invoice.tax_amount is not None else None,
            'currency': invoice.currency,
            'line_items': invoice.line_items,
        }
        return Response(data)


class ExpensePagination(PageNumberPagination):
    page_size = 10
    page_size_query_param = "page_size"
    max_page_size = 100


class BudgetPagination(PageNumberPagination):
    page_size = 10
    page_size_query_param = "page_size"
    max_page_size = 100


class ExpenseViewSet(WorkspaceModulePermissionMixin, WorkspaceScopedViewSet):
    permission_module = 'expense'
    queryset = Expense.objects.all()
    serializer_class = ExpenseSerializer
    search_fields = ['name', 'description']
    filterset_class = ExpenseFilter
    pagination_class = ExpensePagination
    ordering_fields = ['name', 'amount', 'status', 'spent_from', 'created_at', 'updated_at', 'approved_at']
    ordering = ['-created_at']

    def get_queryset(self):
        return super().get_queryset().select_related(
            'category',
            'event',
            'created_by',
            'approved_by',
        )

    def filter_queryset(self, queryset):
        qs = super().filter_queryset(queryset)
        from apps.common.condition_filters import apply_expense_condition_filters

        return apply_expense_condition_filters(qs, self.request)

    def get_serializer_context(self):
        context = super().get_serializer_context()
        workspace_id = self.kwargs.get('workspace_id')
        context['workspace_id'] = workspace_id
        if workspace_id and 'workspace' not in context:
            context['workspace'] = Workspace.objects.filter(id=workspace_id).first()
        return context

    def perform_create(self, serializer):
        workspace_id = self.kwargs.get('workspace_id')
        workspace = get_object_or_404(Workspace, id=workspace_id)
        expense = serializer.save(workspace=workspace, created_by=self.request.user)
        _log(expense, self.request.user, 'expense_created',
             f'Expense "{expense.name}" created for {expense.currency} {expense.amount}')
        try:
            from apps.notifications.emitters import emit_notification_event
            emit_notification_event(
                workspace_id=workspace_id,
                event_type='expense.created',
                payload={
                    'expense_id': str(expense.id),
                    'expense_title': expense.name or '',
                    'actor_id': str(self.request.user.id),
                    'target_url': f'/events/{workspace_id}/expenses/{expense.id}',
                },
            )
        except Exception:
            pass

    def perform_update(self, serializer):
        from ..services.expense_workflow_service import (
            revert_approved_expense_to_draft,
        )

        old = serializer.instance
        was_approved = old.status == ExpenseStatus.APPROVED
        # Snapshot fields we care about before saving
        tracked = ['name', 'amount', 'currency', 'description',
                   'spent_from', 'spent_to', 'category_id', 'event_id']
        before = {f: str(getattr(old, f, '') or '') for f in tracked}
        expense = serializer.save()
        after = {f: str(getattr(expense, f, '') or '') for f in tracked}
        changes = {
            f: {'old': before[f], 'new': after[f]}
            for f in tracked
            if before[f] != after[f]
        }
        _log(expense, self.request.user, 'expense_updated',
             f'Expense "{expense.name}" updated',
             changes=changes)
        # Editing an approved expense invalidates approval — back to draft.
        if was_approved:
            expense = revert_approved_expense_to_draft(
                expense, actor=self.request.user
            )

    @action(detail=False, methods=['get'], url_path='field-choices')
    def field_choices(self, request, workspace_id=None):
        """Return enum options for expense form (status)."""
        return Response({
            'status': [{'value': c[0], 'label': c[1]} for c in ExpenseStatus.choices],
        })

    @action(detail=True, methods=['post'])
    def approve(self, request, workspace_id=None, pk=None):
        expense = self.get_object()
        try:
            approve_expense(expense, actor=request.user)
        except ExpensePermissionError as exc:
            return Response({'error': exc.message}, status=status.HTTP_403_FORBIDDEN)
        except ExpenseWorkflowError as exc:
            return Response({'error': exc.message}, status=status.HTTP_400_BAD_REQUEST)
        return Response({'status': 'expense approved'})

    @action(detail=True, methods=['post'])
    def reject(self, request, workspace_id=None, pk=None):
        expense = self.get_object()
        reason = (request.data.get('reason') or '').strip()
        try:
            reject_expense(expense, actor=request.user, reason=reason)
        except ExpensePermissionError as exc:
            return Response({'error': exc.message}, status=status.HTTP_403_FORBIDDEN)
        except ExpenseWorkflowError as exc:
            return Response({'error': exc.message}, status=status.HTTP_400_BAD_REQUEST)
        return Response({'status': 'expense rejected'})

    @action(detail=True, methods=['get'], url_path='activity-log')
    def activity_log(self, request, workspace_id=None, pk=None):
        """Return the activity timeline for a single expense."""
        expense = self.get_object()
        activities = expense.activities.select_related('user').order_by('-created_at')
        serializer = ExpenseActivitySerializer(activities, many=True)
        return Response(serializer.data)

class ExpenseItemViewSet(WorkspaceModulePermissionMixin, viewsets.GenericViewSet):
    permission_module = 'expense'
    """Allows deleting individual expense line items."""
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        workspace_id = self.kwargs.get('workspace_id')
        expense_id = self.kwargs.get('expense_pk')
        return ExpenseItem.objects.filter(
            expense__workspace_id=workspace_id,
            expense_id=expense_id,
        )

    def destroy(self, request, workspace_id=None, expense_pk=None, pk=None):
        item = get_object_or_404(
            ExpenseItem,
            pk=pk,
            expense_id=expense_pk,
            expense__workspace_id=workspace_id,
        )
        item.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class BudgetViewSet(WorkspaceModulePermissionMixin, WorkspaceScopedViewSet):
    permission_module = 'budget'
    queryset = Budget.objects.all()
    serializer_class = BudgetSerializer
    filterset_class = BudgetFilter
    pagination_class = BudgetPagination
    search_fields = ['title', 'description', 'event__name']
    ordering_fields = [
        'title',
        'total_budget',
        'total_spent',
        'total_committed',
        'created_at',
        'updated_at',
    ]
    ordering = ['-created_at']
    filter_backends = [DjangoFilterBackend, filters.SearchFilter, filters.OrderingFilter]

    def get_queryset(self):
        return super().get_queryset().select_related('event', 'created_by')

    def filter_queryset(self, queryset):
        qs = super().filter_queryset(queryset)
        from apps.common.condition_filters import apply_budget_condition_filters

        return apply_budget_condition_filters(qs, self.request)

    def get_serializer_context(self):
        context = super().get_serializer_context()
        workspace_id = self.kwargs.get('workspace_id')
        context['workspace_id'] = workspace_id
        if workspace_id and 'workspace' not in context:
            context['workspace'] = Workspace.objects.filter(id=workspace_id).first()
        return context

    def perform_create(self, serializer):
        workspace_id = self.kwargs.get('workspace_id')
        workspace = get_object_or_404(Workspace, id=workspace_id)
        serializer.save(workspace=workspace, created_by=self.request.user)

    @action(detail=False, methods=['get'], url_path='workspace-summary')
    def workspace_summary(self, request, workspace_id=None):
        workspace_id = workspace_id or self.kwargs.get('workspace_id')
        data = get_workspace_expense_summary(workspace_id)
        return Response(data)

    @action(detail=False, methods=['get'], url_path='linked-event-ids')
    def linked_event_ids(self, request, workspace_id=None):
        """Event IDs that already have a budget (for create form; not paginated)."""
        workspace_id = workspace_id or self.kwargs.get('workspace_id')
        ids = Budget.objects.filter(workspace_id=workspace_id).values_list(
            'event_id', flat=True
        )
        return Response({'event_ids': [str(x) for x in ids if x is not None]})

    @action(detail=True, methods=['get'])
    def summary(self, request, workspace_id=None, pk=None):
        budget = self.get_object()
        return Response({
            'total_budget': budget.total_budget,
            'total_budget_base': budget.total_budget_base,
            'total_spent': budget.total_spent,
            'total_committed': budget.total_committed,
            'remaining_budget': budget.remaining_budget,
            'utilization': budget.budget_utilization,
            'has_unconverted': budget.has_unconverted,
            'currency': budget.currency,
            'base_currency': budget.base_currency_at_save,
            'exchange_rate': budget.exchange_rate,
            'rate_date': budget.rate_date,
        })


class ExchangeRateView(WorkspaceModulePermissionMixin, APIView):
    permission_module = 'expense'

    def get_required_permission_action(self):
        return 'read'
    """GET /expenses/exchange-rate/?from=GBP&to=USD"""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, workspace_id):
        from_c = (request.query_params.get('from') or '').upper()
        to_c = (request.query_params.get('to') or '').upper()

        if len(from_c) != 3 or len(to_c) != 3:
            return Response(
                {'error': 'from and to must be 3-letter ISO currency codes'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if from_c == to_c:
            return Response({
                'rate': '1.00000000',
                'source': 'same_currency',
                'date': date.today().isoformat(),
                'manual_required': False,
            })

        rate = get_rate(from_c, to_c)
        if rate is None:
            return Response({
                'rate': None,
                'source': None,
                'manual_required': True,
            })

        return Response({
            'rate': str(rate),
            'source': 'auto',
            'date': date.today().isoformat(),
            'manual_required': False,
        })


class ExpenseROIEventView(WorkspaceModulePermissionMixin, APIView):
    permission_scope_module = 'expenses'
    """Event-level expense ROI summary."""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, workspace_id, event_id):
        data = get_event_expense_summary(event_id, workspace_id)
        if data is None:
            return Response({'error': 'Event not found'}, status=status.HTTP_404_NOT_FOUND)
        return Response(data)


class ExpenseROIWorkspaceView(WorkspaceModulePermissionMixin, APIView):
    permission_module = 'expense'

    def get_required_permission_action(self):
        return 'read'
    """Workspace-level expense ROI summary (includes by_category)."""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, workspace_id):
        data = get_workspace_expense_summary(workspace_id)
        return Response(data)


class ExpenseROINoEventView(WorkspaceModulePermissionMixin, APIView):
    permission_module = 'expense'

    def get_required_permission_action(self):
        return 'read'
    """Expenses not linked to any event (general expenses)."""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, workspace_id):
        data = get_expenses_without_event_summary(workspace_id)
        return Response(data)


class ExpenseROICategoriesView(WorkspaceMemberMixin, APIView):
    """Category-level totals. Optional event_id for event-scoped."""

    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, workspace_id):
        workspace_id = self.check_workspace_membership(request)
        event_id = request.query_params.get('event_id') or None
        if event_id:
            require_scoped_permission(request.user, workspace_id, 'expenses', 'read')
        else:
            require_permission(request.user, workspace_id, 'expense', 'read')
        data = get_category_totals(workspace_id, event_id=event_id)
        return Response(data)


class ExpenseExportView(WorkspaceModulePermissionMixin, APIView):
    """
    Export expenses as CSV using the same filters as the list view.
    GET /v1/{workspace_id}/expenses/export/ — all rows matching query filters.
    POST body { "expense_ids": ["uuid", ...] } — selected rows.
    """

    permission_module = 'expense'
    permission_classes = [permissions.IsAuthenticated]

    def get_required_permission_action(self):
        return 'read'

    def get(self, request, workspace_id):
        return self._export(request, workspace_id)

    def post(self, request, workspace_id):
        return self._export(request, workspace_id)

    def _export(self, request, workspace_id):
        queryset = resolve_expenses_export_queryset(
            workspace_expenses_queryset(workspace_id),
            request,
        )
        try:
            return build_expenses_csv_response(queryset)
        except ValueError as exc:
            return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)


class ExpenseBulkDeleteView(WorkspaceModulePermissionMixin, APIView):
    """POST /v1/{workspace_id}/expenses/bulk-delete/ body: { expense_ids: [...] }"""

    permission_module = 'expense'
    permission_classes = [permissions.IsAuthenticated]

    def get_required_permission_action(self):
        return 'delete'

    def post(self, request, workspace_id):
        expense_ids = request.data.get('expense_ids')
        if not isinstance(expense_ids, list) or not expense_ids:
            return Response(
                {'error': 'expense_ids must be a non-empty list.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        expense_pks = list(
            workspace_expenses_queryset(workspace_id)
            .filter(id__in=expense_ids)
            .values_list('id', flat=True)
        )
        if not expense_pks:
            return Response(
                {'error': 'No matching expenses found to delete.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        Expense.objects.filter(id__in=expense_pks).delete()
        count = len(expense_pks)
        return Response(
            {'deleted': count, 'message': f'Deleted {count} expense(s).'},
            status=status.HTTP_200_OK,
        )


class BudgetBulkDeleteView(WorkspaceModulePermissionMixin, APIView):
    """POST /v1/{workspace_id}/expenses/budgets/bulk-delete/ body: { budget_ids: [...] }"""

    permission_module = 'budget'
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, workspace_id):
        budget_ids = request.data.get('budget_ids')
        if not isinstance(budget_ids, list) or not budget_ids:
            return Response(
                {'error': 'budget_ids must be a non-empty list.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        budget_pks = list(
            Budget.objects.filter(workspace_id=workspace_id, id__in=budget_ids).values_list(
                'id', flat=True
            )
        )
        if not budget_pks:
            return Response(
                {'error': 'No matching budgets found to delete.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        Budget.objects.filter(id__in=budget_pks).delete()
        count = len(budget_pks)
        return Response(
            {'deleted': count, 'message': f'Deleted {count} budget(s).'},
            status=status.HTTP_200_OK,
        )


class ExpenseBulkApproveView(WorkspaceModulePermissionMixin, APIView):
    """POST /v1/{workspace_id}/expenses/bulk-approve/ body: { expense_ids: [...] }"""

    permission_module = 'expense'
    permission_classes = [permissions.IsAuthenticated]

    def get_required_permission_action(self):
        return 'edit'

    def post(self, request, workspace_id):
        expense_ids = request.data.get('expense_ids')
        if not isinstance(expense_ids, list) or not expense_ids:
            return Response(
                {'error': 'expense_ids must be a non-empty list.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        expenses = list(
            workspace_expenses_queryset(workspace_id)
            .filter(
                id__in=expense_ids,
                status__in=[ExpenseStatus.DRAFT, ExpenseStatus.PENDING],
            )
        )
        if not expenses:
            return Response(
                {'error': 'No approvable expenses found.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        approved = 0
        errors = []
        for expense in expenses:
            try:
                approve_expense(expense, actor=request.user)
                approved += 1
            except ExpensePermissionError as exc:
                return Response({'error': exc.message}, status=status.HTTP_403_FORBIDDEN)
            except ExpenseWorkflowError as exc:
                errors.append({'expense_id': str(expense.id), 'error': exc.message})
        if errors and approved == 0:
            return Response(
                {'error': errors[0]['error'], 'errors': errors},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return Response(
            {
                'approved': approved,
                'message': f'Approved {approved} expense(s).',
                'errors': errors or None,
            },
            status=status.HTTP_200_OK,
        )


class ExpenseBulkRejectView(WorkspaceModulePermissionMixin, APIView):
    """POST /v1/{workspace_id}/expenses/bulk-reject/ body: { expense_ids: [...], reason?: str }"""

    permission_module = 'expense'
    permission_classes = [permissions.IsAuthenticated]

    def get_required_permission_action(self):
        return 'edit'

    def post(self, request, workspace_id):
        expense_ids = request.data.get('expense_ids')
        if not isinstance(expense_ids, list) or not expense_ids:
            return Response(
                {'error': 'expense_ids must be a non-empty list.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        reason = (request.data.get('reason') or '').strip()
        expenses = list(
            workspace_expenses_queryset(workspace_id)
            .filter(
                id__in=expense_ids,
                status__in=[ExpenseStatus.DRAFT, ExpenseStatus.PENDING],
            )
        )
        if not expenses:
            return Response(
                {'error': 'No rejectable expenses found.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        rejected = 0
        errors = []
        for expense in expenses:
            try:
                reject_expense(expense, actor=request.user, reason=reason)
                rejected += 1
            except ExpensePermissionError as exc:
                return Response({'error': exc.message}, status=status.HTTP_403_FORBIDDEN)
            except ExpenseWorkflowError as exc:
                errors.append({'expense_id': str(expense.id), 'error': exc.message})
        if errors and rejected == 0:
            return Response(
                {'error': errors[0]['error'], 'errors': errors},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return Response(
            {
                'rejected': rejected,
                'message': f'Rejected {rejected} expense(s).',
                'errors': errors or None,
            },
            status=status.HTTP_200_OK,
        )


class ExpenseReportPdfView(WorkspaceModulePermissionMixin, APIView):
    permission_module = 'expense'

    def get_required_permission_action(self):
        return 'read'
    """Generate and download expense report as PDF."""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, workspace_id):
        pdf_bytes = generate_pdf(workspace_id)
        filename = f"expense-report-{timezone.now().strftime('%Y-%m-%d')}.pdf"
        response = HttpResponse(pdf_bytes, content_type='application/pdf')
        response['Content-Disposition'] = f'attachment; filename="{filename}"'
        return response
