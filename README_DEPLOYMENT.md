# Production Deployment Guide: CI/CD & Portainer GitOps

This document outlines the deployment architecture for the project using GitHub Actions, GHCR, and Portainer GitOps on TrueNAS SCALE.

## 1. Architecture Overview
- **CI/CD Pipeline**: `.github/workflows/deploy.yml` lints, tests, builds, and pushes Docker images to GHCR (GitHub Container Registry) whenever a commit is pushed to `main` or a semantic version tag (e.g., `v1.0.0`) is created. It does **not** call a Portainer webhook.
- **Image Registry**: GHCR stores the built images.
- **Deployment**: Production has to pick up the new image from GHCR — either manually in Portainer (**Pull and redeploy** with **Re-pull image** enabled) or via Portainer's own GitOps polling if configured there — preserving all database volumes and environment variables.

---

## 2. GitHub Secrets Setup
No custom repository secrets are required for `.github/workflows/deploy.yml` (`GITHUB_TOKEN` is automatically provided by GitHub Actions for pushing to GHCR).

---

## 3. Portainer Configuration (GitOps Mode)

### Step 3.1: Authenticate Portainer with GHCR
Since the image is private, Portainer must be allowed to pull it.
1. In GitHub, create a Personal Access Token (Classic) with the `read:packages` scope.
2. In Portainer, go to **Registries > Add registry**.
3. Select **GitHub Container Registry**.
4. Enable Authentication.
5. Use your GitHub Username and paste the Personal Access Token as the password. Save it.

### Step 3.2: Create the GitOps Stack
1. Go to **Stacks > Add stack**.
2. Name the stack (e.g., `unitaryx-prod`).
3. Select **Repository** build method.
4. Set Repository URL to your GitHub repo (e.g., `https://github.com/username/unitaryx`).
5. Set Repository reference to `refs/heads/main`.
6. Configure **Automatic updates** (GitOps polling) if you want Portainer to check for updates automatically, or trigger updates manually via **Pull and redeploy** with **Re-pull image** enabled.
7. Under **Environment variables**, set the required production values:
   - `SECRET_KEY`, `ADMIN_EMAIL`, `ADMIN_PASS`, `SUPERADMIN_EMAIL`, `SUPERADMIN_PASSWORD`
   - `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`
8. Click **Deploy the stack**.

### Additional Environment Variables
The following environment variables are read by the backend (`backend/app.py`), entrypoint (`docker-entrypoint.sh`), or `docker-compose.yml`:

| Variable | Default in code | Purpose |
|---|---|---|
| `TRUSTED_PROXY_HOPS` | `1` | Number of reverse proxies in front of the app (`ProxyFix` `x_for` count) |
| `COOKIE_SECURE` | `False` | Sets `Secure` flag on session cookies (set `true` behind HTTPS) |
| `RATELIMIT_STORAGE_URI` | `memory://` (`redis://redis:6379/2` in `docker-compose.yml`) | Flask-Limiter storage backend |
| `NEWSLETTER_MAX_RECIPIENTS` | `400` | Maximum recipients per newsletter send |
| `NEWSLETTER_SEND_DELAY` | `0.5` | Delay in seconds between newsletter emails |
| `APP_URL` | `https://unitaryx.org` | Canonical public URL for links in transactional emails |
| `SITE_URL` | `https://unitaryx.org` | Base URL for canonical tags, link previews and the sitemap |
| `MAIL_LOCALE` | `en` | Default locale for email templates (`en` or `hi`) |
| `PASSWORD_HASH_METHOD` | `pbkdf2:sha256:260000` | Werkzeug password hash method |
| `GUNICORN_WORKERS` | `2` | Gunicorn worker count (`docker-compose.yml`) |
| `GUNICORN_THREADS` | `4` | Gunicorn threads per worker (`docker-compose.yml`) |
| `GUNICORN_TIMEOUT` | `120` | Gunicorn worker timeout in seconds (`docker-compose.yml`) |
| `DB_CONNECT_TIMEOUT` | `60` | Seconds `docker-entrypoint.sh` waits for PostgreSQL |
| `REDIS_CONNECT_TIMEOUT` | `45` | Seconds `docker-entrypoint.sh` waits for Redis |

---

## 4. Rollback Procedure
Portainer Standalone does not natively "rollback" to a previous state automatically. If a deployment fails (e.g., the health check fails):
1. Navigate to your GitHub Repository -> **Actions**.
2. Find the last successful build.
3. If you used a semantic version tag (e.g., `v1.2.0`), you can manually re-trigger a deployment by pointing Portainer's environment variable `APP_VERSION=v1.2.0` and updating the stack manually, OR you can `git revert` the bad commit on `main`, which will automatically trigger a new clean build and deployment.

## 5. Local Development
For local testing without GitOps:
```bash
docker-compose -f docker-compose.yml up --build -d
```
*(Since `build:` was removed from the GitOps `docker-compose.yml`, local development should use an override file like `docker-compose.override.yml` containing the `build: context: .` directives).*

## 6. Database backups and restore test

The database lives in the folder set by `DB_VOLUME_PATH` (default `./data/db`), bind-mounted into the `db` service. That folder is not a backup, so dump the database regularly to a folder **outside** the stack.

**Nightly backup** (on the node that runs the `db` service). Install once:

```bash
sudo mkdir -p /var/backups/unitaryx && sudo chown "$USER" /var/backups/unitaryx
( crontab -l 2>/dev/null; echo '15 2 * * * /path/to/repo/scripts/backup_db.sh >> /var/log/unitaryx_backup.log 2>&1' ) | crontab -
```

`scripts/backup_db.sh` writes `unitaryx_YYYYmmdd_HHMMSS.sql.gz`, verifies it is a valid, non-empty dump, and keeps 14 days (`KEEP_DAYS`). It exits non-zero on failure. Also copy the folder off the machine (NAS, rclone to cloud storage): a backup on the same disk does not survive a disk failure.

**Restore test** (run monthly and after any infrastructure change). Restores the newest dump into a throwaway container and prints row counts, without touching production:

```bash
scripts/restore_test.sh
```

**Real restore** into the live database (after taking a fresh backup of what is there):

```bash
zcat /var/backups/unitaryx/<file>.sql.gz | docker exec -i $(docker ps -q -f name=unitaryx_db) psql -U unitaryx -d unitaryx -v ON_ERROR_STOP=1 -1
```

The dump contains a full schema, so restore into an empty database (drop and recreate the `public` schema first) to avoid duplicate-object errors. Dumps contain user emails and password hashes: keep them private and out of git.

**Startup check:** the app refuses to boot if any table is missing after initialization, so an empty database shows up as a crash-looping service instead of a site that returns 500s.
