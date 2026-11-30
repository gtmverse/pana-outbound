import uuid
from django.db import models
from django.conf import settings

class TaskGroup(models.Model):
    MODULE_TYPE_CHOICES = [
        ('event', 'Event'),
        ('lead', 'Lead'),
    ]
    
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    
    # Generic module reference (event or lead)
    module_type = models.CharField(
        max_length=20,
        choices=MODULE_TYPE_CHOICES,
        default='event'
    )
    module_id = models.UUIDField()
    
    # Legacy event field - kept for backward compatibility
    event = models.ForeignKey(
        'events.Event', 
        on_delete=models.CASCADE, 
        related_name='task_groups',
        null=True,
        blank=True
    )
    workspace = models.ForeignKey(
        'workspaces.Workspace', 
        on_delete=models.CASCADE, 
        related_name='task_groups'
    )
    title = models.CharField(max_length=255)
    description = models.TextField(blank=True, null=True)
    order = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['order', 'created_at']
        verbose_name = 'Task Group'
        verbose_name_plural = 'Task Groups'
        indexes = [
            models.Index(fields=['module_type', 'module_id']),
            models.Index(fields=['workspace', 'module_type', 'module_id']),
        ]

    def __str__(self):
        return self.title

class Task(models.Model):
    PRIORITY_CHOICES = [
        ('LOW', 'Low'),
        ('MEDIUM', 'Medium'),
        ('HIGH', 'High'),
        ('CRITICAL', 'Critical'),
    ]

    STATUS_CHOICES = [
        ('OPEN', 'Open'),
        ('IN_PROGRESS', 'In Progress'),
        ('DONE', 'Done'),
    ]

    MODULE_TYPE_CHOICES = [
        ('event', 'Event'),
        ('lead', 'Lead'),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    
    # Generic module reference (event or lead)
    module_type = models.CharField(
        max_length=20,
        choices=MODULE_TYPE_CHOICES,
        default='event'
    )
    module_id = models.UUIDField()
    
    # Legacy event field - kept for backward compatibility
    event = models.ForeignKey(
        'events.Event', 
        on_delete=models.CASCADE, 
        related_name='tasks',
        null=True,
        blank=True
    )
    workspace = models.ForeignKey(
        'workspaces.Workspace', 
        on_delete=models.CASCADE, 
        related_name='tasks'
    )
    group = models.ForeignKey(
        'TaskGroup',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='tasks'
    )
    title = models.CharField(max_length=255)
    description = models.TextField(blank=True, null=True)
    assignee = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='assigned_tasks'
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name='created_tasks'
    )
    due_date = models.DateTimeField(null=True, blank=True)
    priority = models.CharField(
        max_length=20, 
        choices=PRIORITY_CHOICES, 
        default='MEDIUM'
    )
    status = models.CharField(
        max_length=20, 
        choices=STATUS_CHOICES, 
        default='OPEN'
    )
    depends_on = models.ManyToManyField(
        'self',
        blank=True,
        symmetrical=False,
        related_name='dependent_tasks'
    )
    template_item_id = models.UUIDField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['due_date', '-priority']
        indexes = [
            models.Index(fields=['module_type', 'module_id']),
            models.Index(fields=['workspace', 'module_type', 'module_id']),
        ]
