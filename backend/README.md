# Event Growth Platform Backend

Provides authentication, workspace management, event management, and lead capture intelligence. Built with Django + DRF.

## Architecture: Modular Monolith
The codebase follows a **Modular Monolith** pattern.
- **Rule**: "One Feature = One File/Folder". Avoid massive monolithic files (e.g., no 5000-line `views.py`).
- **Location**: All domain logic lives in `backend/apps/`.

## Directory Structure
```text
backend/
├── apps/               # DOMAIN MODULES (Start Here!)
│   ├── users/          # Auth, Profiles, OTP
│   ├── workspaces/     # Multi-tenancy, Teams
│   ├── events/         # Event Management Core
│   ├── leads/          # Lead Capture & Person Identity
│   └── integrations/   # Google/Outlook & CRM Sync
├── common/             # Shared Utilities (Permissions, Exceptions)
├── config/             # Django Project Settings (URLs, WSGI)
└── manage.py

```

## 🚀 Development Guide: How to Add a New Feature

### 1. Identify the Domain
Where does your feature belong?
- Is it about **User Auth**? -> `apps/users/`
- Is it about **Company/Team**? -> `apps/workspaces/`
- Is it about a **Specific Event**? -> `apps/events/`
- Is it about **Lead Capture**? -> `apps/leads/`
- Is it a **New Domain**? -> Create a new folder `apps/new_feature/`

### 2. Follow the Structure
Every app MUST follow this structure:
```text
apps/<app_name>/
├── models/             # One file per model (e.g., `event.py`, `task.py`)
├── api/                # One file per feature set (e.g., `event_crud.py`, `tasks.py`)
├── services/           # Business Logic (e.g., `task_assignment.py`)
├── serializers/        # Serializers (e.g., `event_serializers.py`)
└── urls.py             # App-specific routes
```

### 3. Step-by-Step Implementation
1.  **Model**: Add your model in `models/<feature>.py`. Expose it in `models/__init__.py`.
2.  **Logic**: Write complex business logic in `services/<feature>_service.py`. Do NOT put logic in views.
3.  **API**: Create a view in `api/<feature>.py` using DRF.
4.  **Route**: Add the URL in the app's `urls.py`.
5.  **Expose**: Ensure the app is registered in `config/settings/base.py` if it's a new app.

### 4. Naming Conventions
- **Files**: Snake case (e.g., `otp_service.py`).
- **Classes**: Pascal case (e.g., `EventTask`).
- **Variables**: Snake case (e.g., `current_user`).

---

## Technical Stack
- **Framework**: Django 4 + Django REST Framework
- **Auth**: SimpleJWT (Access/Refresh tokens)
- **Async**: Celery + Redis
- **DB**: PostgreSQL (Production) / SQLite (Dev)
- **Docs**: drf-spectacular (OpenAPI)

## 🗄️ Database & Schema Management

### Where is the data stored?
- **Local Development**: Data is stored in a file named `db.sqlite3` in the backend folder. This allows you to easily reset your database by simply deleting this file.
- **Production/Docker**: Data is stored in a **PostgreSQL** volume (managed by Docker).

### How to Modify the Database Schema?
**NEVER** write SQL manually. Always use Django Models.

1.  **Locate the Model**: Find the file in `apps/<app_name>/models/`.
    - User/Auth -> `apps/users/models/user.py`
    - Workspaces -> `apps/workspaces/models/workspace.py`
    - Events -> `apps/events/models/event.py`
2.  **Edit the Class**: Add or modify fields (e.g., `nickname = models.CharField(...)`).
3.  **Run Migrations**:
    ```bash
    # 1. Create migration file (Generates instructions)
    python manage.py makemigrations

    # 2. Apply changes to DB (Executes SQL)
    python manage.py migrate
    ```

### How to Reset the Database? (Local Only)
If your database gets messy or broken locally, run:
```bash
./scripts/reset_db.sh
```
*Warning: This deletes all local data!*

### Database Scalability & Future Proofing
**"Why are we using SQLite? Will it break later?"**
No. Django abstracts the database layer effectively.
- **Development**: We use `db.sqlite3` for speed and zero-configuration setup.
- **Production**: logic automatically switches to **PostgreSQL** via `DATABASE_URL`.
- **Switching**: You can switch your local env to Postgres at any time by just changing the `.env` file. No code changes required.

- **Switching**: You can switch your local env to Postgres at any time by just changing the `.env` file. No code changes required.

### 🛠️ Using the ORM (Object-Relational Mapping)
We use the built-in **Django ORM**. It allows you to interact with the database using Python instead of SQL.

**How to Access the Database Shell:**
To interact with the data directly (like a super-admin console):
```bash
python manage.py shell
```

**Common Commands in Shell:**
```python
# Import your models
from apps.users.models import User
from apps.events.models import Event

# Query Data
all_users = User.objects.all()
one_user = User.objects.get(email="admin@example.com")
active_events = Event.objects.filter(status="active")

# Create Data
Event.objects.create(name="Launch Party", budget=5000)
```

## Run Locally
```bash
# 1. Setup Venv
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt

# 2. Env Vars
cp ../example.env ./.env

# 3. Migrate & Run
python manage.py migrate
python manage.py runserver
```

## API Documentation
Once running, visit: `http://localhost:8000/api/docs/`
