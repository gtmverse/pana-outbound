# Share app — public-facing Next.js surface

Dedicated App Router app for client-exposed pages: forms (`/f/`), event landing pages (`/e/`), and business cards (`/bc/`). Deploy separately from the main `frontend/` app so you can map custom domains and workspace subdomains without mixing auth or workspace UI.

Public routes use **server-side rendering**: data is fetched on the server in `app/*/page.tsx`, with client components handling interactivity (form submission, tracking, copy link, etc.).

## Local development

```bash
cd share
pnpm install   # or npm install
cp .env.example .env.local
pnpm dev       # http://localhost:3001
```

## Environment variables

| Variable | Example | Purpose |
| -------- | ------- | ------- |
| `NEXT_PUBLIC_API_URL` | `http://localhost:8000/api` | Django REST API |
| `NEXT_PUBLIC_SHARE_DOMAIN` | `http://localhost:3001` | Canonical origin for QR / share links |
| `NEXT_PUBLIC_PUBLIC_BASE_DOMAIN` | `localhost:3001` | Hostname used to parse workspace subdomains (e.g. `acme.localhost:3001`) |
| `NEXT_PUBLIC_APP_DOMAIN` | `localhost:3000` | Main app hostname (excluded from tenant parsing) |

Mobile deep-link env vars (`ANDROID_*`, `IOS_*`, `APP_ENV`) match the main frontend — see `lib/wellKnown/`.

## Routes

| Path | Description |
| ---- | ----------- |
| `/f/[id]` | Public form (embed-friendly) |
| `/e/[id]` | Public event / landing page |
| `/bc/[id]` | Public business card |
| `/.well-known/assetlinks.json` | Android App Links |
| `/.well-known/apple-app-site-association` | iOS Universal Links |

## Subdomain routing (scaffold)

When `NEXT_PUBLIC_PUBLIC_BASE_DOMAIN` is set, middleware resolves `{slug}.{base}` via `GET /api/public/workspaces/resolve/{slug}/` and attaches `x-tenant-slug` / `x-workspace-id` headers. Pages still use path-based IDs today; workspace-scoped routing and custom domains will plug into this layer later.

## Deployment

Deploy as its own Vercel **service** inside the monorepo project (see root `vercel.json`), or as a separate Vercel project pointing at the `share/` directory.

### Monorepo (recommended)

Root `vercel.json` registers three services:

| Service | Directory | Routing |
| ------- | --------- | ------- |
| `frontend` | `frontend/` | Main app domain (`mathiverse.gridapps.in`) — `/` |
| `share` | `share/` | Share subdomain (`share.mathiverse.gridapps.in`) — `/` |
| `backend` | `backend/` | `/_/backend` |

**Vercel project setup**

1. Import the GitHub repo as **one** Vercel project.
2. Set **Framework Preset** to **Services** (required when `experimentalServices` is present).
3. Add domains in Vercel → Domains:
   - `mathiverse.gridapps.in` → routes to **frontend**
   - `share.mathiverse.gridapps.in` → routes to **share** (via `subdomain: "share"`)
   - `*.share.mathiverse.gridapps.in` → wildcard for workspace subdomains (`{slug}.share...`)
4. Set environment variables per service (or shared):
   - **share**: `NEXT_PUBLIC_SHARE_DOMAIN=share.mathiverse.gridapps.in`, `NEXT_PUBLIC_API_URL`, etc.
   - **frontend**: `NEXT_PUBLIC_APP_DOMAIN=mathiverse.gridapps.in`, `NEXT_PUBLIC_SHARE_DOMAIN=share.mathiverse.gridapps.in`

Workspace public URLs: `https://{slug}.share.mathiverse.gridapps.in/f/{id}`

The main `frontend/` app still serves `/f/`, `/e/`, `/bc/` for backward compatibility until share is fully cut over.

### Separate Vercel project (alternative)

If Services preview is unavailable on your team, create a **second** Vercel project:

- **Root Directory**: `share`
- **Domain**: `share.mathiverse.gridapps.in` + wildcard `*.share.mathiverse.gridapps.in`

Use the same env vars as in `.env.example`.

## Relationship to `frontend/`

Public pages were copied from `frontend/pages/{f,e,bc}/` with only the dependencies they need. The share app now uses the App Router (`app/`) for SSR and metadata; when updating public UI, change both apps until the main frontend routes are deprecated, or extract shared packages later.
