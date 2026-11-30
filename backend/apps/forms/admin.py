from django.contrib import admin
from .models import Form, FormSubmission


@admin.register(Form)
class FormAdmin(admin.ModelAdmin):
    list_display = ('name', 'workspace', 'module', 'status', 'view_count', 'created_at')
    list_filter = ('status', 'module')
    search_fields = ('name',)


@admin.register(FormSubmission)
class FormSubmissionAdmin(admin.ModelAdmin):
    list_display = ('form', 'submitted_at', 'converted_to_lead')
    list_filter = ('converted_to_lead',)
