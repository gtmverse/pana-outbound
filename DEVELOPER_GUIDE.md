# Quick Start Guide: Generic Task Management

## For Developers

### Adding Task Management to Any Module

Follow these 3 simple steps to add full task management to any module in your application:

---

## Step 1: Create a Wrapper Component

Create a new component file for your module's tasks:

```typescript
// components/{module}/ModuleTasks.tsx
import { useTaskModule } from "@/hooks/useTaskModule";
import GenericTaskManager from "@/components/shared/tasks/GenericTaskManager";

interface ModuleTasksProps {
  moduleId: string;
  workspaceId: string;
}

export default function ModuleTasks({
  moduleId,
  workspaceId,
}: ModuleTasksProps) {
  const config = useTaskModule("module", moduleId, workspaceId);
  return <GenericTaskManager moduleConfig={config} />;
}
```

**Replace**:

- `{module}` with your module name (e.g., `events`, `leads`, `projects`)
- `'module'` with your module type (must match backend)

---

## Step 2: Add Backend URL Route

Add task routes to your module's URL configuration:

```python
# backend/apps/{module}/urls.py
from django.urls import path, include

urlpatterns = [
    # ... your existing routes

    # Add this line:
    path('<uuid:module_id>/tasks/', include('apps.tasks.api.urls')),
]
```

**Replace**:

- `{module}` with your app name
- `module_id` with your parameter name (e.g., `event_id`, `lead_id`, `project_id`)

---

## Step 3: Use in Your Detail Page

Add the tasks component to your module's detail page:

```typescript
// pages/{module}/[id]/index.tsx
import ModuleTasks from "@/components/{module}/ModuleTasks";

export default function ModuleDetailPage() {
  const { id } = useRouter().query;
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = userData?.active_workspace?.id;

  return (
    <div>
      {/* Your other content */}

      <ModuleTasks moduleId={id} workspaceId={workspaceId} />
    </div>
  );
}
```

---

## That's It! 🎉

You now have:

- ✅ Task creation, editing, deletion
- ✅ Task groups
- ✅ Filtering by status, priority, assignee
- ✅ Search functionality
- ✅ Sorting by any field
- ✅ Bulk operations
- ✅ Statistics dashboard
- ✅ Professional UI

---

## Complete Example: Adding to Projects

### 1. Create Component

```typescript
// components/projects/ProjectTasks.tsx
import { useTaskModule } from "@/hooks/useTaskModule";
import GenericTaskManager from "@/components/shared/tasks/GenericTaskManager";

interface ProjectTasksProps {
  projectId: string;
  workspaceId: string;
}

export default function ProjectTasks({
  projectId,
  workspaceId,
}: ProjectTasksProps) {
  const config = useTaskModule("project", projectId, workspaceId);
  return <GenericTaskManager moduleConfig={config} />;
}
```

### 2. Update Type Definition

```typescript
// hooks/useTaskModule.ts
export type ModuleType = "event" | "lead" | "project"; // Add 'project'
```

### 3. Update Hook Logic

```typescript
// hooks/useTaskModule.ts
const basePath =
  moduleType === "event"
    ? `/v1/${workspaceId}/events/${moduleId}/tasks`
    : moduleType === "lead"
    ? `/v1/${workspaceId}/leads/${moduleId}/tasks`
    : `/v1/${workspaceId}/projects/${moduleId}/tasks`; // Add this
```

### 4. Add Backend Route

```python
# backend/apps/projects/urls.py
from django.urls import path, include

urlpatterns = [
    path('<uuid:project_id>/tasks/', include('apps.tasks.api.urls')),
]
```

### 5. Update Backend Model

```python
# backend/apps/tasks/models.py
MODULE_TYPE_CHOICES = [
    ('event', 'Event'),
    ('lead', 'Lead'),
    ('project', 'Project'),  # Add this
]
```

### 6. Use in Page

```typescript
// pages/projects/[id]/index.tsx
import ProjectTasks from "@/components/projects/ProjectTasks";

export default function ProjectDetailPage() {
  const { id } = useRouter().query;
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = userData?.active_workspace?.id;

  return (
    <div>
      <h1>Project Details</h1>
      <ProjectTasks projectId={id} workspaceId={workspaceId} />
    </div>
  );
}
```

---

## API Endpoints Created

When you add task management to a module, these endpoints are automatically available:

### Tasks

```
GET    /api/v1/{workspace_id}/{module}/{module_id}/tasks/
POST   /api/v1/{workspace_id}/{module}/{module_id}/tasks/
GET    /api/v1/{workspace_id}/{module}/{module_id}/tasks/{task_id}/
PATCH  /api/v1/{workspace_id}/{module}/{module_id}/tasks/{task_id}/
DELETE /api/v1/{workspace_id}/{module}/{module_id}/tasks/{task_id}/
PATCH  /api/v1/{workspace_id}/{module}/{module_id}/tasks/bulk_update/
POST   /api/v1/{workspace_id}/{module}/{module_id}/tasks/bulk_delete/
```

### Task Groups

```
GET    /api/v1/{workspace_id}/{module}/{module_id}/tasks/groups/
POST   /api/v1/{workspace_id}/{module}/{module_id}/tasks/groups/
GET    /api/v1/{workspace_id}/{module}/{module_id}/tasks/groups/{group_id}/
PATCH  /api/v1/{workspace_id}/{module}/{module_id}/tasks/groups/{group_id}/
DELETE /api/v1/{workspace_id}/{module}/{module_id}/tasks/groups/{group_id}/
```

---

## Troubleshooting

### Tasks not loading?

- ✅ Check that `workspaceId` and `moduleId` are defined
- ✅ Verify the backend route is registered
- ✅ Check browser console for errors
- ✅ Verify API endpoint returns 200

### Can't create tasks?

- ✅ Ensure you've created a task group first
- ✅ Check that `module_type` is in `MODULE_TYPE_CHOICES`
- ✅ Verify user has permissions
- ✅ Check network tab for error details

---

**Happy Task Managing! 🚀**
