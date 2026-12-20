# لوحة متابعة المهام — صيدليات ومعامل د. سامح

Refactored 3-tier architecture (Nginx Frontend + Node.js/Express Backend + PostgreSQL 16 Database) preserving the exact UI and application logic from `code_artifact.html`, Dockerized behind an **Nginx Reverse Proxy** with strict **HTTPS-only** enforcement at `https://taskat.alosratraining.online/`.

## Project Structure

- `frontend/` — Static HTML/CSS/JS extracted verbatim from `code_artifact.html`, plus `js/api-client.js` (REST + Server-Sent Events real-time sync adapter) and `nginx.conf`.
- `backend/` — Node.js Express API server (`port 4000`) with PostgreSQL persistence, 25MB JSON payload support, and `/api/events` SSE hub.
- `database/init.sql` — PostgreSQL `documents` table schema (`JSONB` + index).
- `nginx/taskat.alosratraining.online.conf` — Host Nginx reverse proxy configuration for `https://taskat.alosratraining.online/` (TLS termination, HTTP-to-HTTPS `301` redirect, HSTS/security headers, and unbuffered SSE proxying).
- `docker-compose.yml` — Full stack orchestration (`db`, `backend`, `frontend` bound to `127.0.0.1:${APP_PORT:-8070}`).

## Security & HTTPS Enforcement

1. **Loopback-only container port**: `db` and `backend` run strictly on the isolated `internal` Docker network, and `frontend` binds only to `127.0.0.1:8070` so no backend or container port is exposed directly on the public interface.
2. **Host Nginx Reverse Proxy (`nginx/taskat.alosratraining.online.conf`)**: Terminates TLS for `taskat.alosratraining.online`, redirects all plain `http://` requests (`301`) to `https://taskat.alosratraining.online`, sets `Strict-Transport-Security` and security headers, and forwards `X-Forwarded-Proto`.
3. **Container Nginx & Express defense-in-depth**: Container Nginx (`frontend/nginx.conf`) redirects any `X-Forwarded-Proto: http` request to `https://` with `301`, and Express (`backend/src/server.js`) redirects `GET`/`HEAD` HTTP requests or rejects non-GET HTTP requests with `403` when `ENFORCE_HTTPS=true`.

## VPS Deployment

1. Copy `.env.example` to `.env` and fill in your values:
   ```bash
   cp .env.example .env
   ```
   Set a strong `POSTGRES_PASSWORD` (and adjust `APP_PORT` if needed; defaults to `8070`).

2. Build and start the Docker stack:
   ```bash
   docker compose up -d --build
   ```

3. Install the Nginx reverse proxy site on the host:
   ```bash
   sudo cp nginx/taskat.alosratraining.online.conf /etc/nginx/sites-available/taskat.alosratraining.online
   sudo ln -s /etc/nginx/sites-available/taskat.alosratraining.online /etc/nginx/sites-enabled/taskat.alosratraining.online
   ```

4. Obtain the Let's Encrypt TLS certificate (if not already present):
   ```bash
   sudo mkdir -p /var/www/certbot
   sudo certbot certonly --webroot -w /var/www/certbot -d taskat.alosratraining.online
   ```

5. Validate and reload Nginx:
   ```bash
   sudo nginx -t && sudo systemctl reload nginx
   ```
