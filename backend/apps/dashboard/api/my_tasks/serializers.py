"""Serializers for the personal "my tasks" dashboard feed.

Read-only: this endpoint never writes. Task mutations keep going through
``apps.tasks`` so there is a single write path.
"""

from rest_framework import serializers

from apps.tasks.models import Task


class MyTasksLeadSerializer(serializers.Serializer):
    """Minimal lead card shown next to each task."""

    id = serializers.UUIDField(read_only=True)
    slug = serializers.CharField(read_only=True, allow_null=True)
    name = serializers.SerializerMethodField()
    company = serializers.CharField(read_only=True, allow_blank=True)
    job_title = serializers.CharField(read_only=True, allow_blank=True)
    email = serializers.EmailField(read_only=True, allow_null=True)
    phone = serializers.CharField(read_only=True, allow_null=True)
    status = serializers.CharField(read_only=True, allow_blank=True)
    event_id = serializers.SerializerMethodField()
    event_name = serializers.SerializerMethodField()
    next_follow_up_date = serializers.DateTimeField(read_only=True, allow_null=True)

    def get_name(self, obj):
        return self.context.get("lead_name") or ""

    def get_event_id(self, obj):
        return str(obj.event_id) if obj.event_id else None

    def get_event_name(self, obj):
        event = getattr(obj, "event", None)
        return (getattr(event, "name", None) or obj.event_name or "") or None


class MyTasksAssigneeSerializer(serializers.Serializer):
    """Who the task itself is assigned to (may differ from the lead owner)."""

    id = serializers.UUIDField(read_only=True)
    name = serializers.SerializerMethodField()
    email = serializers.EmailField(read_only=True, allow_null=True)

    def get_name(self, obj):
        name = (getattr(obj, "name", "") or "").strip()
        if name:
            return name
        return (obj.email or "").split("@")[0]


class AssignedLeadTaskSerializer(serializers.ModelSerializer):
    """
    One row of the feed: an open task plus the lead it belongs to.

    ``bucket``/``is_overdue``/``lead_name`` are precomputed by
    ``apps.dashboard.services.my_tasks_data`` and passed in through
    ``context['task_meta']`` keyed by task id.
    """

    lead_name = serializers.SerializerMethodField()
    lead = serializers.SerializerMethodField()
    assignee = serializers.SerializerMethodField()
    bucket = serializers.SerializerMethodField()
    is_overdue = serializers.SerializerMethodField()

    class Meta:
        model = Task
        fields = [
            "id",
            "title",
            "description",
            "status",
            "priority",
            "due_date",
            "bucket",
            "is_overdue",
            "lead_name",
            "lead",
            "assignee",
            "created_at",
            "updated_at",
        ]
        read_only_fields = fields

    def _meta_for(self, obj) -> dict:
        return (self.context.get("task_meta") or {}).get(str(obj.id), {})

    def get_lead_name(self, obj):
        return self._meta_for(obj).get("lead_name", "")

    def get_lead(self, obj):
        meta = self._meta_for(obj)
        lead = meta.get("lead")
        if lead is None:
            return None
        return MyTasksLeadSerializer(
            lead,
            context={"lead_name": meta.get("lead_name", "")},
        ).data

    def get_assignee(self, obj):
        if not obj.assignee:
            return None
        return MyTasksAssigneeSerializer(obj.assignee).data

    def get_bucket(self, obj):
        return self._meta_for(obj).get("bucket")

    def get_is_overdue(self, obj):
        return bool(self._meta_for(obj).get("is_overdue", False))
