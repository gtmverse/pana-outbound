# event-management/backend/apps/expenses/api/serializers.py
from rest_framework import serializers
from ..models import ExpenseCategory, Invoice, Expense, Budget, ExpenseItem, ExpenseActivity
from ..services.expense_conversion import BASE_AMOUNT_FIELDS, populate_expense_base_amount
import re

TAX_NAME_REGEX = re.compile(r"^[A-Za-z][A-Za-z\s&-]*$")

class ExpenseCategorySerializer(serializers.ModelSerializer):
    parent_name = serializers.CharField(source='parent.name', read_only=True, allow_null=True)
    
    class Meta:
        model = ExpenseCategory
        fields = '__all__'
        read_only_fields = ('id', 'workspace', 'created_at', 'updated_at')

    def validate_name(self, value):
        name = (value or "").strip()
        if not name:
            raise serializers.ValidationError("Category name is required.")

        workspace_id = self.context.get("workspace_id")
        if not workspace_id:
            view = self.context.get("view")
            if view is not None:
                workspace_id = getattr(view, "kwargs", {}).get("workspace_id")
        if not workspace_id and self.instance is not None:
            workspace_id = self.instance.workspace_id

        if workspace_id:
            qs = ExpenseCategory.objects.filter(
                workspace_id=workspace_id,
                name__iexact=name,
            )
            if self.instance is not None:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError(
                    f'A category named "{name}" already exists in this workspace.'
                )
        return name


class InvoiceSerializer(serializers.ModelSerializer):
    uploaded_by_name = serializers.CharField(source='uploaded_by.name', read_only=True, allow_null=True)
    
    class Meta:
        model = Invoice
        fields = '__all__'
        read_only_fields = ('id', 'workspace', 'uploaded_by', 'created_at', 'updated_at', 'ocr_status', 'ocr_error')

class ExpenseItemSerializer(serializers.ModelSerializer):
    category_name = serializers.CharField(source='category.name', read_only=True, allow_null=True)
    category_color = serializers.CharField(source='category.color', read_only=True, allow_null=True)

    class Meta:
        model = ExpenseItem
        fields = '__all__'
        read_only_fields = ('id', 'expense', 'created_at', 'updated_at', 'tax_amount')

class InvoiceSummarySerializer(serializers.ModelSerializer):
    """Lightweight read-only invoice snapshot embedded in expense responses."""
    class Meta:
        model = Invoice
        fields = (
            'id', 'file_url', 's3_key', 'file_type', 'file_size',
            'ocr_status', 'vendor_name', 'invoice_number', 'invoice_date',
            'total_amount', 'tax_amount', 'currency',
        )


class ExpenseSerializer(serializers.ModelSerializer):
    category_name = serializers.CharField(source='category.name', read_only=True, allow_null=True)
    category_color = serializers.CharField(source='category.color', read_only=True, allow_null=True)
    event_title = serializers.CharField(source='event.name', read_only=True)
    activation_name = serializers.CharField(
        source='activation.name', read_only=True, allow_null=True
    )
    created_by_name = serializers.CharField(source='created_by.name', read_only=True, allow_null=True)
    created_by_email = serializers.EmailField(source='created_by.email', read_only=True, allow_null=True)
    created_by_avatar_url = serializers.SerializerMethodField()
    approved_by_name = serializers.CharField(source='approved_by.name', read_only=True, allow_null=True)
    items = ExpenseItemSerializer(many=True, required=False)
    # Read: all invoices linked to this expense via Invoice.expense FK
    invoices = InvoiceSummarySerializer(many=True, read_only=True)
    # Write: list of invoice UUIDs to attach on create/update
    invoice_ids = serializers.ListField(
        child=serializers.UUIDField(),
        write_only=True,
        required=False,
        allow_null=True,
        default=list,
    )
    exchange_rate = serializers.DecimalField(
        max_digits=18,
        decimal_places=8,
        required=False,
        allow_null=True,
    )
    manual_exchange_rate = serializers.BooleanField(required=False, default=False)
    amount_base = serializers.DecimalField(
        max_digits=15,
        decimal_places=2,
        read_only=True,
    )
    base_currency_at_save = serializers.CharField(read_only=True)
    rate_date = serializers.DateField(read_only=True)
    effective_amount_base = serializers.SerializerMethodField()

    def get_effective_amount_base(self, obj):
        workspace_id = self.context.get("workspace_id")
        if not workspace_id:
            workspace_id = getattr(obj, "workspace_id", None)
        if not workspace_id:
            return None
        from ..services.currency_aggregation import resolve_effective_amount_base

        resolved = resolve_effective_amount_base(obj, str(workspace_id))
        return float(resolved) if resolved is not None else None

    def get_created_by_avatar_url(self, obj):
        from apps.events.services.event_activity import user_avatar_url
        if not obj.created_by_id:
            return None
        return user_avatar_url(obj.created_by)

    class Meta:
        model = Expense
        fields = (
            'id', 'workspace', 'event', 'event_title',
            'activation', 'activation_name',
            'name', 'amount', 'currency', 'amount_base', 'effective_amount_base',
            'exchange_rate',
            'rate_date', 'base_currency_at_save', 'manual_exchange_rate',
            'description',
            'spent_from', 'spent_to', 'category', 'category_name', 'category_color',
            'taxes', 'tax_amount', 'status',
            'approved_by', 'approved_by_name', 'approved_at',
            'rejection_reason',
            'created_by', 'created_by_name', 'created_by_email', 'created_by_avatar_url',
            'created_at', 'updated_at',
            'items', 'invoices', 'invoice_ids',
        )
        read_only_fields = (
            'id', 'workspace', 'created_by', 'created_at', 'updated_at',
            'status', 'approved_by', 'approved_at', 'rejection_reason', 'tax_amount',
            'amount_base', 'effective_amount_base', 'base_currency_at_save', 'rate_date',
        )

    def validate_currency(self, value):
        workspace_id = self.context.get('workspace_id')
        code = (value or 'USD').strip().upper()
        if not workspace_id:
            return code
        from ..services.currency_aggregation import validate_expense_currency
        try:
            return validate_expense_currency(workspace_id, code)
        except ValueError as exc:
            raise serializers.ValidationError(str(exc)) from exc

    def _get_workspace(self):
        workspace = self.context.get('workspace')
        if workspace:
            return workspace
        workspace_id = self.context.get('workspace_id')
        if workspace_id:
            from apps.workspaces.models import Workspace
            return Workspace.objects.filter(id=workspace_id).first()
        return getattr(self.instance, 'workspace', None)

    def _apply_base_amount(self, expense):
        workspace = self._get_workspace()
        if not workspace:
            return expense
        populate_expense_base_amount(expense, workspace)
        expense.save(update_fields=BASE_AMOUNT_FIELDS)
        return expense
    
    def validate_taxes(self, value):
        for tax in value or []:
            # Validate tax name
            name = (tax.get("name") or "").strip()

            if not name:
                raise serializers.ValidationError(
                    "Tax name cannot be empty."
                )

            if not TAX_NAME_REGEX.fullmatch(name):
                raise serializers.ValidationError(
                    f"'{name}' is not a valid tax name."
                )
            
            # Validate tax rate
            rate = tax.get("rate")

            if rate is None or rate == "":
                raise serializers.ValidationError(
                    "Tax rate is required."
                )

            try:
                rate = float(rate)
            except (TypeError, ValueError):
                raise serializers.ValidationError(
                    "Tax rate must be a valid number."
                )

            if rate < 0 or rate > 100:
                raise serializers.ValidationError(
                    "Tax rate must be between 0 and 100."
                )
            tax["rate"] = rate
        return value

    def validate(self, attrs):
        activation = attrs.get("activation", getattr(self.instance, "activation", None))
        event = attrs.get("event", getattr(self.instance, "event", None))
        if activation is not None:
            if event is None:
                raise serializers.ValidationError(
                    {"activation": "Set an event before linking an activation."}
                )
            if str(activation.event_id) != str(event.id):
                raise serializers.ValidationError(
                    {"activation": "Activation must belong to the selected event."}
                )
        return attrs

    def create(self, validated_data):
        items_data = validated_data.pop('items', [])
        invoice_ids = validated_data.pop('invoice_ids', None) or []
        expense = Expense.objects.create(**validated_data)
        for item_data in items_data:
            ExpenseItem.objects.create(expense=expense, **item_data)
        if invoice_ids:
            Invoice.objects.filter(
                id__in=invoice_ids, workspace=expense.workspace,
            ).update(expense=expense)
        return self._apply_base_amount(expense)

    def update(self, instance, validated_data):
        items_data = validated_data.pop('items', None)
        invoice_ids = validated_data.pop('invoice_ids', None)
        instance = super().update(instance, validated_data)

        if items_data is not None:
            instance.items.all().delete()
            for item_data in items_data:
                ExpenseItem.objects.create(expense=instance, **item_data)

        if invoice_ids is not None:
            Invoice.objects.filter(expense=instance).update(expense=None)
            if invoice_ids:
                Invoice.objects.filter(
                    id__in=invoice_ids, workspace=instance.workspace,
                ).update(expense=instance)

        return self._apply_base_amount(instance)

class ExpenseActivitySerializer(serializers.ModelSerializer):
    created_by = serializers.SerializerMethodField()
    created_by_email = serializers.SerializerMethodField()
    created_by_avatar_url = serializers.SerializerMethodField()

    class Meta:
        model = ExpenseActivity
        fields = (
            'id',
            'action',
            'details',
            'changes',
            'created_by',
            'created_by_email',
            'created_by_avatar_url',
            'created_at',
        )
        read_only_fields = fields

    def get_created_by(self, obj):
        if obj.user:
            return getattr(obj.user, 'name', None) or obj.user.email or str(obj.user)
        return None

    def get_created_by_email(self, obj):
        if not obj.user_id:
            return None
        return getattr(obj.user, 'email', None)

    def get_created_by_avatar_url(self, obj):
        from apps.events.services.event_activity import user_avatar_url
        if not obj.user_id:
            return None
        return user_avatar_url(obj.user)


class BudgetSerializer(serializers.ModelSerializer):
    event_title = serializers.CharField(source='event.name', read_only=True, allow_null=True)
    created_by_name = serializers.CharField(source='created_by.name', read_only=True, allow_null=True)
    remaining_budget = serializers.SerializerMethodField()
    budget_utilization = serializers.SerializerMethodField()
    rollup_currency = serializers.SerializerMethodField()
    effective_budget_base = serializers.SerializerMethodField()
    effective_total_spent = serializers.SerializerMethodField()
    effective_total_committed = serializers.SerializerMethodField()
    effective_remaining_budget = serializers.SerializerMethodField()
    budget_base_unconverted = serializers.SerializerMethodField()
    category_variance = serializers.SerializerMethodField()

    class Meta:
        model = Budget
        fields = '__all__'
        read_only_fields = (
            'id', 'workspace', 'created_by', 'created_at', 'updated_at',
            'total_spent', 'total_committed', 'has_unconverted',
            'total_budget_base', 'exchange_rate', 'rate_date', 'base_currency_at_save',
            'rollup_currency', 'effective_budget_base', 'effective_total_spent',
            'effective_total_committed', 'effective_remaining_budget',
            'budget_base_unconverted', 'category_variance',
        )

    def validate_category_allocations(self, value):
        if value in (None, ""):
            return {}
        if not isinstance(value, dict):
            raise serializers.ValidationError("category_allocations must be an object")
        workspace = self._get_workspace()
        if not workspace and self.instance is not None:
            workspace = self.instance.workspace
        if not workspace:
            return value
        from ..services.budget_category_allocations import normalize_category_allocations

        return normalize_category_allocations(workspace, value)

    def get_category_variance(self, obj):
        from ..services.budget_category_variance import get_budget_category_variance

        return get_budget_category_variance(obj, self._workspace_id())

    def _workspace_id(self):
        workspace_id = self.context.get('workspace_id')
        if workspace_id:
            return str(workspace_id)
        if self.instance is not None:
            return str(self.instance.workspace_id)
        return None

    def get_rollup_currency(self, obj):
        workspace_id = self._workspace_id()
        if not workspace_id:
            return (obj.base_currency_at_save or obj.currency or "USD").upper()
        from ..services.currency_aggregation import get_workspace_base_currency

        return get_workspace_base_currency(workspace_id)

    def get_effective_budget_base(self, obj):
        workspace_id = self._workspace_id()
        if not workspace_id:
            return float(obj.total_budget_base or obj.total_budget or 0)
        from ..services.budget_conversion import resolve_effective_budget_base

        resolved = resolve_effective_budget_base(obj, workspace_id)
        return float(resolved) if resolved is not None else None

    def get_budget_base_unconverted(self, obj):
        return self.get_effective_budget_base(obj) is None

    def _event_expenses(self, obj):
        from ..models import Expense

        if not obj.event_id:
            return Expense.objects.none()
        return Expense.objects.filter(event_id=obj.event_id, workspace_id=obj.workspace_id)

    def get_effective_total_spent(self, obj):
        workspace_id = self._workspace_id()
        if not workspace_id:
            return float(obj.total_spent or 0)
        from ..models.expense import ExpenseStatus
        from ..services.currency_aggregation import sum_amount_base

        return float(
            sum_amount_base(
                self._event_expenses(obj),
                ExpenseStatus.APPROVED,
                workspace_id=workspace_id,
            )
        )

    def get_effective_total_committed(self, obj):
        workspace_id = self._workspace_id()
        if not workspace_id:
            return float(obj.total_committed or 0)
        from ..models.expense import ExpenseStatus
        from ..services.currency_aggregation import sum_amount_base

        return float(
            sum_amount_base(
                self._event_expenses(obj),
                ExpenseStatus.PENDING,
                workspace_id=workspace_id,
            )
        )

    def get_effective_remaining_budget(self, obj):
        base = self.get_effective_budget_base(obj)
        if base is None:
            return None
        spent = self.get_effective_total_spent(obj)
        return max(float(base) - spent, 0.0)

    def get_remaining_budget(self, obj):
        effective = self.get_effective_remaining_budget(obj)
        if effective is not None:
            return effective
        return obj.remaining_budget

    def get_budget_utilization(self, obj):
        base = self.get_effective_budget_base(obj)
        if base is None or float(base) <= 0:
            return 0
        spent = self.get_effective_total_spent(obj)
        return (spent / float(base)) * 100

    def _get_workspace(self):
        workspace = self.context.get('workspace')
        if workspace:
            return workspace
        workspace_id = self.context.get('workspace_id')
        if workspace_id:
            from apps.workspaces.models import Workspace
            return Workspace.objects.filter(id=workspace_id).first()
        return getattr(self.instance, 'workspace', None)

    def _apply_budget_base(self, budget):
        from ..services.budget_conversion import (
            BUDGET_BASE_FIELDS,
            populate_budget_base_amount,
        )
        workspace = self._get_workspace()
        if not workspace:
            return budget
        populate_budget_base_amount(budget, workspace)
        budget.save(update_fields=BUDGET_BASE_FIELDS)
        return budget

    def _sync_event_allocated_budget(self, budget):
        from ..services.event_budget_sync import sync_event_from_budget

        sync_event_from_budget(budget)
        return budget

    def create(self, validated_data):
        budget = super().create(validated_data)
        budget = self._apply_budget_base(budget)
        return self._sync_event_allocated_budget(budget)

    def update(self, instance, validated_data):
        instance = super().update(instance, validated_data)
        if any(k in validated_data for k in ('total_budget', 'currency')):
            instance = self._apply_budget_base(instance)
            return self._sync_event_allocated_budget(instance)
        return instance
