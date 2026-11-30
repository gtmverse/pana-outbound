# Production Deployment Guide

This guide covers deploying the Event Management Platform to production.

## Architecture

- **Frontend**: Vercel (Next.js)
- **Backend**: Railway (Django)
- **Database**: Supabase (PostgreSQL)
- **Redis**: Railway (for Celery)

## Recommended: Railway (Backend)

Railway is the **best choice** for Django backend because:
- ✅ Easy setup with GitHub integration
- ✅ Automatic deployments
- ✅ Built-in Redis support
- ✅ Works seamlessly with Supabase
- ✅ Good pricing ($5/month starter, pay-as-you-go)
- ✅ Supports Docker
- ✅ Environment variables management
- ✅ Logs and monitoring

### Railway Deployment Steps

1. **Sign up**: Go to [railway.app](https://railway.app) and sign up with GitHub

2. **Create New Project**:
   - Click "New Project"
   - Select "Deploy from GitHub repo"
   - Choose your repository

3. **Add Database Service** (if not using Supabase):
   - Click "+ New" → "Database" → "Add PostgreSQL"
   - Railway will provide `DATABASE_URL` automatically

4. **Add Redis Service** (for Celery):
   - Click "+ New" → "Database" → "Add Redis"
   - Railway will provide `REDIS_URL` automatically

5. **Deploy Backend**:
   - Click "+ New" → "GitHub Repo" → Select your repo
   - Railway will detect the Dockerfile
   - Set root directory to `/backend` (if deploying from monorepo)

6. **Configure Environment Variables**:
   ```
   DJANGO_SETTINGS_MODULE=project.settings.production
   DJANGO_SECRET_KEY=your-secret-key-here
   DEBUG=False
   ALLOWED_HOSTS=your-backend.railway.app,your-custom-domain.com
   DATABASE_URL=postgresql://... (from Supabase)
   REDIS_URL=redis://... (from Railway Redis service)
   CORS_ALLOWED_ORIGINS=https://your-frontend.vercel.app
   EMAIL_HOST=smtp.gmail.com
   EMAIL_PORT=587
   EMAIL_USE_TLS=True
   EMAIL_HOST_USER=your-email@gmail.com
   EMAIL_HOST_PASSWORD=your-app-password
   DEFAULT_FROM_EMAIL=noreply@yourdomain.com
   ```

7. **Deploy**:
   - Railway will automatically build and deploy
   - Get your backend URL (e.g., `https://your-app.railway.app`)

8. **Run Migrations**:
   - In Railway dashboard, go to your service
   - Click "Deployments" → "View Logs"
   - Or use Railway CLI:
     ```bash
     railway run python manage.py migrate
     ```

9. **Create Superuser** (optional):
   ```bash
   railway run python manage.py createsuperuser
   ```

## Alternative Options

### Option 2: Render

**Pros**: Free tier available, easy setup
**Cons**: Slower cold starts, limited free tier

**Steps**:
1. Sign up at [render.com](https://render.com)
2. Create new "Web Service"
3. Connect GitHub repo
4. Settings:
   - Build Command: `cd backend && pip install -r requirements.txt`
   - Start Command: `cd backend && gunicorn project.wsgi:application`
   - Environment: `Python 3`
5. Add environment variables (same as Railway)
6. Add Redis service (for Celery)

### Option 3: Fly.io

**Pros**: Global edge deployment, good performance
**Cons**: More complex setup

**Steps**:
1. Install Fly CLI: `curl -L https://fly.io/install.sh | sh`
2. Login: `fly auth login`
3. Create app: `fly launch` (in backend directory)
4. Deploy: `fly deploy`

### Option 4: DigitalOcean App Platform

**Pros**: Reliable, good support
**Cons**: More expensive

## Supabase Setup

1. **Create Project**: Go to [supabase.com](https://supabase.com)
2. **Get Connection String**:
   - Go to Project Settings → Database
   - Copy "Connection string" → "URI"
   - Format: `postgresql://postgres:[PASSWORD]@[HOST]:5432/postgres`
3. **Set in Backend**: Use as `DATABASE_URL` environment variable

## Vercel Frontend Setup

1. **Connect Repository**: Import your GitHub repo to Vercel
2. **Configure**:
   - Framework Preset: Next.js
   - Root Directory: `frontend`
   - Build Command: `npm run build`
   - Output Directory: `.next`
3. **Environment Variables**:
   ```
   NEXT_PUBLIC_API_URL=https://your-backend.railway.app/api
   NEXTAUTH_URL=https://your-frontend.vercel.app
   NEXTAUTH_SECRET=your-secret-here
   GOOGLE_CLIENT_ID=your-google-client-id
   GOOGLE_CLIENT_SECRET=your-google-client-secret
   ```
4. **Deploy**: Vercel will auto-deploy on push

## Production Checklist

### Backend
- [ ] Set `DEBUG=False`
- [ ] Set strong `DJANGO_SECRET_KEY`
- [ ] Configure `ALLOWED_HOSTS`
- [ ] Set up `DATABASE_URL` (Supabase)
- [ ] Set up `REDIS_URL` (for Celery)
- [ ] Configure CORS for frontend domain
- [ ] Set up email (SMTP)
- [ ] Run migrations
- [ ] Create superuser
- [ ] Test API endpoints
- [ ] Set up domain (optional)
- [ ] Enable SSL/HTTPS

### Frontend
- [ ] Set `NEXT_PUBLIC_API_URL` to production backend
- [ ] Set `NEXTAUTH_URL` to production frontend
- [ ] Configure OAuth providers (Google, etc.)
- [ ] Test authentication flow
- [ ] Test API integration
- [ ] Set up custom domain (optional)

### Database
- [ ] Run migrations on Supabase
- [ ] Backup strategy
- [ ] Connection pooling (if needed)

## Environment Variables Reference

### Backend (Railway/Render/etc.)

```bash
# Django
DJANGO_SETTINGS_MODULE=project.settings.production
DJANGO_SECRET_KEY=generate-with-openssl-rand-hex-32
DEBUG=False
ALLOWED_HOSTS=your-backend.railway.app,yourdomain.com

# Database (Supabase)
DATABASE_URL=postgresql://postgres:[PASSWORD]@[HOST]:5432/postgres

# Redis (Railway/Upstash/etc.)
REDIS_URL=redis://default:[PASSWORD]@[HOST]:[PORT]

# CORS
CORS_ALLOWED_ORIGINS=https://your-frontend.vercel.app

# Email
EMAIL_HOST=smtp.gmail.com
EMAIL_PORT=587
EMAIL_USE_TLS=True
EMAIL_HOST_USER=your-email@gmail.com
EMAIL_HOST_PASSWORD=your-app-password
DEFAULT_FROM_EMAIL=noreply@yourdomain.com
```

### Frontend (Vercel)

```bash
NEXT_PUBLIC_API_URL=https://your-backend.railway.app/api
NEXTAUTH_URL=https://your-frontend.vercel.app
NEXTAUTH_SECRET=generate-secret-here
GOOGLE_CLIENT_ID=your-google-client-id
GOOGLE_CLIENT_SECRET=your-google-client-secret
```

## Testing Production

1. **Health Check**: `GET https://your-backend.railway.app/api/health/`
2. **API Test**: Use Postman collection with production URLs
3. **Frontend**: Test login, signup, API calls
4. **Database**: Verify data persistence
5. **Celery**: Test async tasks (if applicable)

## Monitoring & Logs

- **Railway**: Built-in logs in dashboard
- **Vercel**: Analytics and logs in dashboard
- **Supabase**: Database logs in dashboard

## Troubleshooting

### Backend not starting
- Check logs in Railway dashboard
- Verify environment variables
- Check `ALLOWED_HOSTS` includes your domain

### Database connection errors
- Verify `DATABASE_URL` format
- Check Supabase connection settings
- Ensure IP whitelist (if applicable)

### CORS errors
- Add frontend URL to `CORS_ALLOWED_ORIGINS`
- Check `CORS_ALLOW_CREDENTIALS=True`

### Static files not loading
- Run `collectstatic` in production
- Check `STATIC_ROOT` and `STATIC_URL`

## Cost Estimate

- **Railway**: ~$5-20/month (backend + Redis)
- **Vercel**: Free tier (hobby) or $20/month (pro)
- **Supabase**: Free tier (500MB) or $25/month (pro)
- **Total**: ~$5-45/month depending on usage

