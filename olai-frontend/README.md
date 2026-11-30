# Olai frontend — individual / solo product

Next.js app for the **individual** plan segment (`plan_segment=individual`).  
Sibling team app: [`../frontend`](../frontend) → `events.pana.space`.

| | |
|---|---|
| Local | http://localhost:3002 |
| Production | https://olai.pana.space |
| API | Same Django backend as Events (`NEXT_PUBLIC_API_URL`) |

## Status 

Scaffolded from `frontend/` so individual routes (home, brand kit, onboarding paywall, etc.) keep working while we peel team-only surfaces and extract shared packages.

- Brand tokens: teal primary in `styles/globals.css`
- Signup always uses `plan_segment=individual` (`lib/authConfig.js`)
- Team users are redirected to `NEXT_PUBLIC_TEAM_APP_URL`
- Events app redirects individual users to `NEXT_PUBLIC_OLAI_URL`

## Local development

```bash
cd olai-frontend
pnpm install
cp .env.example .env.local
# Set NEXTAUTH_SECRET (can match frontend locally)
pnpm dev   # :3002
```

Backend needs:

```bash
INDIVIDUAL_FRONTEND_URL=http://localhost:3002
# CORS already allows :3002 in local.py / base defaults
```

## Environment

| Variable | Purpose |
|----------|---------|
| `NEXT_PUBLIC_API_URL` | Django API |
| `NEXTAUTH_URL` | `http://localhost:3002` / `https://olai.pana.space` |
| `NEXT_PUBLIC_TEAM_APP_URL` | Events app origin for cross-product redirects |
| `GOOGLE_CLIENT_*` | Separate OAuth redirect URI for this origin |

## Deployment

Use a **separate Vercel project** per app (e.g. `event-management-olai-staging`):

1. **Root Directory:** `olai-frontend` (Include files outside root: off)
2. **Framework:** Next.js
3. **Production branch:** `dev-stage`
4. **Create Deployment:** type `dev-stage` only — not a GitHub tree URL
5. Env vars: copy from `.env.example` with staging/production URLs

Root `vercel.json` is intentionally empty of `services` / `experimentalServices` so each Vercel project can deploy one app via Root Directory.  
Backend: `INDIVIDUAL_FRONTEND_URL=https://olai.pana.space` and include that origin in `CORS_ALLOWED_ORIGINS`.

## Next steps

1. Trim team-only pages (`discover`, campaigns, platform admin, …) from this tree  
2. Extract shared packages (`api-client`, `ui`, auth helpers) to stop drift with `frontend/`  
3. Swap logo / marketing assets for Olai branding  
