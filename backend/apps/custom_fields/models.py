import uuid
from django.db import models
from apps.workspaces.models import Workspace

class CustomField(models.Model):
    CATEGORY_CHOICES = [
        ('event', 'Event'),
        ('lead', 'Lead'),
    ]

    TYPE_CHOICES = [
        ('short_text', 'Short Text'),
        ('long_text', 'Long Text'),
        ('number', 'Number'),
        ('single_select', 'Single Select'),
        ('multi_select', 'Multi Select'),
        ('checkbox', 'Checkbox'),
        ('date', 'Date'),
        ('url', 'URL'),
        ('email', 'Email'),
        ('phone', 'Phone'),
        ('rating', 'Rating'),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    workspace = models.ForeignKey(Workspace, on_delete=models.CASCADE, related_name='custom_fields')
    category = models.CharField(max_length=20, choices=CATEGORY_CHOICES)
    
    label = models.CharField(max_length=100)
    name = models.SlugField(max_length=100) # Internal API key
    
    type = models.CharField(max_length=20, choices=TYPE_CHOICES)
    required = models.BooleanField(default=False)
    placeholder = models.CharField(max_length=200, blank=True)
    
    # For select/multi-select
    options = models.JSONField(default=list, blank=True) # list of strings or {label, value} objects
    
    order = models.IntegerField(default=0)
    is_active = models.BooleanField(default=True)
    
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'custom_fields'
        ordering = ['category', 'order', 'created_at']
        unique_together = ['workspace', 'category', 'name']

    def __str__(self):
        return f"{self.label} ({self.category})"
