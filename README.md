# Event Growth Platform - Boilerplate (Django + Next.js + Docker)

## Prerequisites

- Node.js 18+ and npm
- Python 3.11/3.12 (we use 3.13 locally) with `venv`
- Docker Desktop (optional but recommended)
- `psql` / Postgres if you want to run databases outside Docker 

## Local Development (without Docker)

1. **Clone & install deps**

   ```bash
   git clone https://github.com/gridapps/event-management.git
   cd event-management
   ```
   ok vicky
   ok mohan

2. **Backend virtualenv** 

   ```bash
   cd backend
   python3 -m venv .venv
   source .venv/bin/activate
   pip install -r requirements.txt
   ```

3. **Environment variables**
   - Copy `example.env` (or create a new `.env`) into `backend/.env`
   - At minimum set:
     ```
     DJANGO_SECRET_KEY=dev-secret
     DEBUG=1
     DATABASE_URL=sqlite:///db.sqlite3          # or Postgres connection string
     ```

4. **Migrations & runserver**

   ```bash
   python manage.py migrate
   python manage.py runserver
   python manage.py runserver 0.0.0.0:8000
   ```

5. **Frontend**

   ```bash
   cd ../frontend
   npm install
   cp .env.example .env.local          # if present
   npm run dev
   npm run email:dev                        # http://localhost:3000
   ```

6. **Share app (public pages)**

   ```bash
   cd ../share
   npm install
   cp .env.example .env.local
   npm run dev                         # http://localhost:3001
   ```

7. **Olai app (individual / solo plan)**

   ```bash
   cd ../olai-frontend
   pnpm install
   cp .env.example .env.local
   pnpm dev                            # http://localhost:3002
   ```

   Backend: set `INDIVIDUAL_FRONTEND_URL=http://localhost:3002`.  
   See `olai-frontend/README.md`.

8. **Auth config**
   - The frontend expects `NEXT_PUBLIC_API_URL=http://localhost:8000/api`
   - NextAuth needs `NEXTAUTH_SECRET` and (optionally) Google credentials

## Docker Quickstart

1. Copy `.env.example` → `.env` (repo root) and fill in secrets (`DJANGO_SECRET_KEY`, `NEXTAUTH_SECRET`, etc.)
2. Start the stack:
   ```bash
   docker compose up --build backend      # backend, Postgres, Redis, Celery
   docker compose up frontend             # optional containerized Next.js
   ```
3. Services:
   - Backend API: http://localhost:8000
   - Frontend: http://localhost:3000
   - Swagger docs: http://localhost:8000/api/docs/

## Useful Commands

| Action                | Command                                                  |
| --------------------- | -------------------------------------------------------- |
| Backend tests         | `cd backend && source .venv/bin/activate && pytest`      |
| Frontend tests        | `cd frontend && npm test`                                |
| Share app dev         | `cd share && npm run dev`                                |
| Help docs dev         | `cd helpdocs && npm run start` (optional; markdown only) |
| Lint frontend         | `cd frontend && npm run lint`                            |
| Collect static (prod) | `python manage.py collectstatic`                         |
| Create superuser      | `python manage.py createsuperuser`                       |

## Structure

- backend/: Django project (DRF)
- frontend/: Next.js app (authenticated product UI)
- share/: Next.js app (public forms, events, business cards + custom domain host)
- helpdocs/: Docusaurus help documentation site
- docker-compose.yml
- .env.example

## Documentation

| Doc                                                | Description                                                |
| -------------------------------------------------- | ---------------------------------------------------------- |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)       | System architecture (backend, frontend, share, deployment) |
| [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md)         | Environment variables (backend, frontend, share)           |
| [MODULE_PERMISSIONS.md](MODULE_PERMISSIONS.md)     | Role permission matrix                                     |
| [DEPLOYMENT.md](DEPLOYMENT.md)                     | Production deployment                                      |
| [RAILWAY_SETUP.md](RAILWAY_SETUP.md)               | Railway services setup                                     |
| [RAILWAY_ENV_VARS.md](RAILWAY_ENV_VARS.md)         | Railway environment variables                              |
| [TROUBLESHOOTING_AUTH.md](TROUBLESHOOTING_AUTH.md) | Auth and login troubleshooting                             |
| [DEVELOPER_GUIDE.md](DEVELOPER_GUIDE.md)           | Developer onboarding                                       |
| [backend/README.md](backend/README.md)             | Backend development guide                                  |
| [helpdocs/README.md](helpdocs/README.md)           | Help site + REST API reference (`helpdocs/docs/api/`)      |

Optional product specs: [docs/LEAD_CAPTURE_SPEC.md](docs/LEAD_CAPTURE_SPEC.md), [docs/QR_SCANNER.md](docs/QR_SCANNER.md).

Security (RBAC, webhooks, CSP, headers) is implemented in the codebase — no separate audit checklist docs in this repo.

test

