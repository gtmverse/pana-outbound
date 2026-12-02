from django.contrib import admin

from apps.outbound.models import Account, AutopilotCampaign, CampaignLead, CompanyProfile, CreditReservation, ICP


@admin.register(CompanyProfile)
class CompanyProfileAdmin(admin.ModelAdmin):
    list_display = ("workspace", "company_name", "website_url", "status", "analyzed_at")
    search_fields = ("company_name", "website_url")


@admin.register(ICP)
class ICPAdmin(admin.ModelAdmin):
    list_display = ("name", "workspace", "source", "estimated_total", "is_exhausted", "is_active")
    list_filter = ("source", "is_active", "is_exhausted")


@admin.register(Account)
class AccountAdmin(admin.ModelAdmin):
    list_display = ("name", "domain", "workspace", "industry", "employee_count")
    search_fields = ("name", "domain")


@admin.register(AutopilotCampaign)
class AutopilotCampaignAdmin(admin.ModelAdmin):
    list_display = ("name", "workspace", "status", "mode", "credits_spent", "last_run_at")
    list_filter = ("status", "mode")


@admin.register(CampaignLead)
class CampaignLeadAdmin(admin.ModelAdmin):
    list_display = ("campaign", "apollo_person_id", "stage", "credits_spent", "updated_at")
    list_filter = ("stage",)


@admin.register(CreditReservation)
class CreditReservationAdmin(admin.ModelAdmin):
    list_display = ("workspace", "action", "amount", "status", "created_at")
    list_filter = ("status", "action")
