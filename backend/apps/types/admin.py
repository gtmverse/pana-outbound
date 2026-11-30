from django.contrib import admin
from .models import ( EventType, EventSubType)

@admin.register(EventType)
class EventTypeAdmin(admin.ModelAdmin):
    pass

@admin.register(EventSubType)
class EventSubTypeAdmin(admin.ModelAdmin):
    pass