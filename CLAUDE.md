# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A tour-operator CRM: a FastAPI backend (`app/`) that also serves a single-file web front end (`frontend/index.html`, vanilla JS, ~2600 lines). The backend keeps each user's data private and stores it in SQLite or MongoDB, chosen at startup from a connection string.

## Commands

```bash
pip install -r requirements-dev.txt               # requirements.txt + httpx (needed by TestClient)
cp .env.example .env                              # local dev works with the placeholder JWT_SECRET
uvicorn app.main:app --reload --env-file .env     # app at http://127.0.0.1:8000, API docs at /docs

# Backend tests (plain asserts, no pytest)
python test_backend.py                            # DB layer, factory, isolation, frontend serving
python -c "import test_backend as t; t.test_auth_and_isolation()"   # a single test_backend test
python test_auth.py                               # password reset, rate limiting, export/import (runs top to bottom; no single-test entry point)

# Frontend tests (Node >= 20, jsdom), from frontend-tests/
npm install
npm test                                          # layout/overview/bulk/dest/backfill tests against index.html
node layout_test.js                               # a single frontend test file
npm run test:e2e                                  # starts a real uvicorn on a temp DB (port 8124) and drives sign-in/reset/import

docker compose up -d --build                      # production-style: app + Caddy (HTTPS for $DOMAIN)
```

CI (`.github/workflows/tests.yml`) runs both backend test files and both npm scripts.

Both Python test files set `DB_CONNECTION_STRING`, `JWT_SECRET` and `RATE_LIMIT_DISABLED` at module top. They must be set before `app` is imported, because the DB instance, the JWT secret and similar settings are read once, at import time. The same rule applies to any new test or script that imports `app`.

## Architecture

**Database abstraction.** `app/db/base.py` defines the `Database` ABC (`insert/get/find/update/replace/delete/delete_many`, equality filters only). `app/db/factory.py` is the only code that knows about the concrete backends: `mongodb://` or `mongodb+srv://` gives `MongoDatabase`, and anything else is a SQLite path (or `:memory:`). `app/database.py` builds the single shared `db` from `DB_CONNECTION_STRING` (default `data/tour_crm.db`). It lives in its own module so `main.py` and `app/auth/*` can both import it without a circular import. Application code must only use the `Database` interface and never reach into a backend directly. Both backends store schemaless dicts: SQLite keeps one table per collection, each row an `id` plus a JSON blob, so new fields never need a migration. `pymongo` is imported lazily, only when Mongo is used. In a Mongo URI, a database name in the path overrides the default `tour_crm`.

**Generic CRUD routes.** `app/main.py` maps collection names to pydantic models in `COLLECTIONS` (files, bookings, payments, tasks, history). `_register_collection_routes` then generates list/create/get/PUT/PATCH/DELETE for each one under `/api/<collection>`. To add an entity, add a model in `app/models.py` and an entry in `COLLECTIONS`. Models use `extra="allow"` and permissive defaults on purpose: the frontend writes partial documents, and fields the models don't declare must be kept, not dropped. PUT replaces the whole document (this is how the frontend saves edits). PATCH merges. Child entities link to a file through `fileId`. `/api/files/{id}/full` and `/api/files/{id}/cascade` read or delete a file together with its children.

**Per-user isolation (the core invariant).** Every data route depends on `get_current_user` (`app/auth/dependencies.py`, which verifies the Bearer JWT and loads the user from the `users` collection). Every non-`users` document has a `userId` that is always set server-side from the token, never taken from the request body. PATCH strips both `userId` and `id`. Reads, updates and deletes go through `_get_owned_or_404`, which returns 404 (not 403) for other users' documents. Child queries filter on both `fileId` and `userId`. Tests check all of this explicitly. Any new route must keep these rules.

**Auth.** `app/auth/security.py` handles passwords with stdlib PBKDF2-SHA256 (no bcrypt) and tokens with PyJWT HS256. When `APP_ENV=production` (which the Dockerfile sets), the app refuses to start if `JWT_SECRET` is a placeholder or shorter than 32 characters. In development it falls back to a dev secret. Tokens carry `iatms`, the issue time in milliseconds. A password reset sets `passwordChangedAt` on the user, and `get_current_user` rejects any token issued before that time. Password reset (`/api/auth/forgot-password`, `/reset-password`) stores only a SHA-256 hash of a single-use token. Reset links are emailed through `app/auth/email.py` when `SMTP_HOST` is set, and otherwise written to the server log. The response never contains the link. `POST /api/auth/change-password` (signed in, needs the current password) also sets `passwordChangedAt`, so other logins are signed out, and returns a fresh token for the caller. A wrong current password returns 400, not 401, because a 401 makes the frontend log out. `app/auth/ratelimit.py` is an in-process limiter for login, signup and reset; set `RATE_LIMIT_DISABLED=1` to turn it off, which the tests do. `ALLOW_SIGNUP=false` closes new signups. `/api/auth/config` tells the frontend which of these features are enabled.

**Export/import.** `GET /api/export` dumps everything the user owns, without `userId`. `POST /api/import` reissues every id, rebuilds the `fileId` links, and skips files whose `fileNo` the user already has, so importing the same backup twice is harmless.

**Frontend.** `main.py` mounts `frontend/` as static files at `/`. The mount is registered last so the API, `/docs` and `/health` routes take precedence, and any new route must be registered above it. The frontend calls `/api/*` through `apiFetch`, with the token kept in localStorage. A `localStorage.apiBase` override can point it at an API on another host. Excel import/export loads SheetJS from a CDN. The Reports tab builds its one-page sheet (filters: office, period, arrive/travel/depart basis, company, status) from data already in the browser, and loads html2canvas + jsPDF from cdnjs only when "Download PDF" is pressed. The theme is light-only (`color-scheme: light`), with sky/navy CSS tokens on `:root`. Some tokens keep older names such as `--gold`, `--teal` and `--sand`, so existing rules still pick them up.

**Deployment.** The Dockerfile runs uvicorn on `$PORT` (default 8000) with `DB_CONNECTION_STRING=/data/tour_crm.db` on a volume. `docker-compose.yml` puts Caddy in front for automatic HTTPS. With SQLite, run only a single instance. `/health` is public and must never expose the connection string, because Mongo URIs contain credentials (a test checks this).

**Production (Vercel).** Production runs on Vercel (project `yusstours`, team `yossry`, Hobby plan) at https://yusstours.vercel.app, linked to `yossryemad/YussTours`. It moved off Render on 2026-12-30 because Render became unreachable from Egypt. Vercel detects FastAPI and runs `app/main.py` as one Python function; `vercel.json` and `.vercelignore` keep tests and the Docker files out of the bundle. **Pushing to `main` deploys to production automatically**, so only push to `main` what is ready to ship. The function's file system is read-only and nothing on it persists, so production data must live in MongoDB (`DB_CONNECTION_STRING`); without it the app tries to create `data/` for SQLite and fails to start. The Atlas cluster must allow `0.0.0.0/0`, since Vercel's IPs change. Env vars (`DB_CONNECTION_STRING`, `JWT_SECRET`, `APP_ENV=production`, `APP_BASE_URL`, `SMTP_*`) are set in the Vercel project's Settings → Environment Variables, not a `.env` file, and a change needs a redeploy. The in-process rate limiter is per function instance, so it is weaker here than on a single server. Reset emails go out through Brevo's SMTP relay (`SMTP_HOST=smtp-relay.brevo.com`, port 587 with STARTTLS, or 2525 if 587 is blocked). `SMTP_FROM` must be a sender or domain verified in Brevo. The Dockerfile and docker-compose setup still work for self-hosting.
