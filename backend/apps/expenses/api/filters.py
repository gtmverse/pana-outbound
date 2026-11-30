from django.db.models import Q, F, FloatField
from django.db.models.expressions import ExpressionWrapper
from django_filters import rest_framework as filters
from ..models import Expense, Budget


class ExpenseFilter(filters.FilterSet):
    min_amount = filters.NumberFilter(field_name="amount", lookup_expr='gte')
    max_amount = filters.NumberFilter(field_name="amount", lookup_expr='lte')
    spent_after = filters.DateFilter(method='filter_spent_after')
    spent_before = filters.DateFilter(method='filter_spent_before')
    created_after = filters.DateTimeFilter(field_name="created_at", lookup_expr='gte')
    created_before = filters.DateTimeFilter(field_name="created_at", lookup_expr='lte')

    class Meta:
        model = Expense
        fields = ['status', 'event', 'category']

    def filter_spent_after(self, queryset, name, value):
        """Match spent_from or fall back to created_at date when period is unset."""
        return queryset.filter(
            Q(spent_from__gte=value)
            | Q(spent_from__isnull=True, created_at__date__gte=value)
        )

    def filter_spent_before(self, queryset, name, value):
        """Match spent_to/spent_from or fall back to created_at date when period is unset."""
        return queryset.filter(
            Q(spent_to__lte=value)
            | Q(spent_to__isnull=True, spent_from__lte=value)
            | Q(
                spent_from__isnull=True,
                spent_to__isnull=True,
                created_at__date__lte=value,
            )
        )


class BudgetFilter(filters.FilterSet):
    min_budget = filters.NumberFilter(field_name="total_budget", lookup_expr="gte")
    max_budget = filters.NumberFilter(field_name="total_budget", lookup_expr="lte")
    min_spent = filters.NumberFilter(field_name="total_spent", lookup_expr="gte")
    max_spent = filters.NumberFilter(field_name="total_spent", lookup_expr="lte")
    health = filters.CharFilter(method="filter_health")

    class Meta:
        model = Budget
        fields = ["event"]

    def filter_health(self, queryset, name, value):
        if not value or value == "all":
            return queryset
        qs = queryset.filter(total_budget__gt=0).annotate(
            _util=ExpressionWrapper(
                F("total_spent") * 100.0 / F("total_budget"),
                output_field=FloatField(),
            )
        )
        if value == "on_track":
            return qs.filter(_util__lt=80)
        if value == "at_risk":
            return qs.filter(_util__gte=80, _util__lt=100)
        if value == "over_budget":
            return qs.filter(_util__gte=100)
        return queryset
