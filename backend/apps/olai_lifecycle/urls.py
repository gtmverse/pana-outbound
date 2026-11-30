from django.urls import path

from apps.olai_lifecycle.api import views

app_name = 'olai_lifecycle'

urlpatterns = [
    path('first-product-entry/', views.first_product_entry, name='first_product_entry'),
    path('onboarding-progress/', views.onboarding_progress, name='onboarding_progress'),
]
