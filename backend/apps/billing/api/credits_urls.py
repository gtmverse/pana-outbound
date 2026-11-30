from django.urls import path

from apps.billing.api.credits_views import CreditBalanceView, CreditLedgerView

urlpatterns = [
    path('balance/', CreditBalanceView.as_view(), name='credit-balance'),
    path('ledger/', CreditLedgerView.as_view(), name='credit-ledger'),
]
