from django.contrib import admin
from .models import ( OnboardingSession, CalendarConnection, TeamInvitation, PersonalProfile, Company )

@admin.register(Company)
class CompanyAdmin(admin.ModelAdmin):
    pass

@admin.register(OnboardingSession)
class OnboardingSessionAdmin(admin.ModelAdmin):
    pass

@admin.register(PersonalProfile)
class PersonalProfileAdmin(admin.ModelAdmin):
    pass

@admin.register(TeamInvitation)
class TeamInvitationAdmin(admin.ModelAdmin):
    pass

@admin.register(CalendarConnection)
class CalendarConnectionAdmin(admin.ModelAdmin):
    pass