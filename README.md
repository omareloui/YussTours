# Tour CRM — the application

The complete app: a web front end (`frontend/index.html`) and a Python/FastAPI
backend that serves it, with email/password accounts and each user's data kept
private. One command runs all of it:

```bash
pip install -r requirements.txt
cp .env.example .env        # then set JWT_SECRET (see Auth below)
uvicorn app.main:app --reload --env-file .env
```

Open http://127.0.0.1:8000, create an account, and you're in. API docs are at `/docs`.

Under the hood the backend's database layer is abstracted behind one interface, with the
database layer abstracted behind one interface so it can run on **SQLite**
(zero setup, a single file) or **MongoDB** — picked automatically from a
connection string, with no other code changes.

## Structure

```
app/
  db/
    base.py            Database — abstract interface every backend implements
    sqlite_backend.py   SQLiteDatabase — stdlib sqlite3, one table per collection
    mongo_backend.py    MongoDatabase — pymongo, one Mongo collection per collection
    factory.py          create_database(connection_string) -> Database
  auth/
    security.py          password hashing (PBKDF2) + JWT issue/verify
    schemas.py            SignupRequest, LoginRequest, UserPublic, TokenResponse
    dependencies.py        get_current_user — the FastAPI dependency every data route uses
    router.py               /api/auth/signup, /login, /me
  database.py             the shared `db` instance, built once from DB_CONNECTION_STRING
  models.py              pydantic schemas: FileRecord, BookingRecord, PaymentRecord, TaskRecord, HistoryRecord
  main.py                 FastAPI app: auth-gated, per-user CRUD routes for each of the five entities
frontend/
  index.html              the web app — sign-in screen + the full CRM; talks to /api/* with a bearer token
test_backend.py           tests (run with: python test_backend.py)
requirements.txt
.env.example
```

The five entities match the CRM you've been using: **files**, **bookings**
(hotels/cruises/services), **payments**, **tasks**, and **history**.

## How the swap works

`app/db/factory.py` is the only place that knows both backends exist:

```python
create_database("data/tour_crm.db")            # -> SQLiteDatabase
create_database("mongodb://localhost:27017")    # -> MongoDatabase
create_database("mongodb+srv://user:pw@host/")  # -> MongoDatabase
```

Everything else — `main.py`, and any future code — only ever calls methods
on the generic `Database` interface (`insert`, `get`, `find`, `update`,
`replace`, `delete`, `delete_many`), so it works the same regardless of
which backend is live. `app/main.py` reads the connection string from the
`DB_CONNECTION_STRING` environment variable once, at startup.

Both backends store documents as flexible dicts — SQLite keeps one table
per collection with an `id` primary key and a JSON blob column, so adding
a new field to, say, `FileRecord` never needs a migration, same as Mongo.

## Running it

```bash
pip install -r requirements.txt
cp .env.example .env      # edit DB_CONNECTION_STRING if you want Mongo
uvicorn app.main:app --reload
```

Then open http://127.0.0.1:8000/docs for interactive API docs (generated
automatically from the pydantic models).

To switch to MongoDB, either edit `.env` or just set the variable:

```bash
export DB_CONNECTION_STRING="mongodb://localhost:27017"
uvicorn app.main:app --reload --env-file .env
```

No code changes, no restart logic to write — the factory just returns a
different class.

## Auth

Email/password, flat access level — everyone's account works the same
way, there's no admin/role distinction. Every table except `users` itself
carries a `userId` column, set from the signed-in token and never trusted
from the request body, so one account can never see, edit, or delete
another's data. `users` is the one exception: it's the identity anchor
everything else points at, not user-owned data.

```
POST /api/auth/signup   { "email": "...", "password": "..." }  -> { access_token, user }
POST /api/auth/login    { "email": "...", "password": "..." }  -> { access_token, user }
GET  /api/auth/me       (Authorization: Bearer <token>)         -> { id, email, createdAt }
```

Every other route requires `Authorization: Bearer <token>`. Passwords are
hashed with PBKDF2-HMAC-SHA256 (random salt, 200k iterations, stdlib
only — no bcrypt compilation to worry about); tokens are JWTs signed with
`JWT_SECRET`, valid for `JWT_EXPIRE_DAYS` (defaults to 30). **Set a real
random `JWT_SECRET` before deploying anywhere** — generate one with:

```bash
python -c "import secrets; print(secrets.token_hex(32))"
```

## API shape

Every entity gets the same five endpoints, each scoped to the signed-in
user. For `files`:

| Method | Path                      | Does |
|---|---|---|
| GET    | `/api/files`              | list all files |
| POST   | `/api/files`              | create a file |
| GET    | `/api/files/{id}`         | fetch one file |
| PUT    | `/api/files/{id}`         | replace a file's fields entirely |
| PATCH  | `/api/files/{id}`         | partial update (merge) |
| DELETE | `/api/files/{id}`         | delete one file |

...and the same shape for `/api/bookings`, `/api/payments`, `/api/tasks`,
`/api/history`.

Two convenience endpoints match what the CRM's file-detail view needs in
one call instead of five:

- `GET /api/files/{id}/full` — the file plus its bookings, payments,
  tasks and history in one response.
- `DELETE /api/files/{id}/cascade` — deletes the file and everything
  linked to it.

## Testing

```bash
python test_backend.py
```

Runs CRUD against SQLite (including a real file-on-disk round trip),
checks the factory dispatches both connection-string shapes correctly,
verifies password hashing, and drives the full FastAPI app through its
HTTP layer — signup/login, that every data route 401s without a token,
and that two different users genuinely can't see, edit, or delete each
other's files/bookings/payments/tasks/history, including a check that a
client can't just send someone else's `userId` in the request body to
fake ownership. (MongoDB isn't exercised end-to-end since no server is
available to test against here — only its class wiring and the factory's
dispatch to it are checked. Point `DB_CONNECTION_STRING` at a real Mongo
instance and the same `Database` contract applies.)

## The web app

`frontend/index.html` is the CRM you've been building — files, bookings, payments,
tasks, history, archive, cancelled, production report, calendar, import/backup,
duplicate/share/print — now talking to this API instead of Claude's built-in storage.

- **Sign-in screen first.** Sign up or log in with email + password; the token is kept in
  the browser so a reload keeps you signed in, and an expired/invalid token sends you back
  to sign-in with a message. **Log out** is under the 👤 icon.
- **Your data, only yours.** Logging out wipes the screen's in-memory data, so the next
  person on the same browser never sees it.
- **Saves are confirmed by the server.** If a save fails (offline, rejected), the form stays
  open with what you typed instead of silently losing it.
- **Other devices:** there's no live push; the app re-fetches your data whenever you switch
  back to its tab.
- **Different host for the API?** In the browser console:
  `localStorage.setItem('apiBase', 'https://your-api-host')`.
- Print uses the browser's own print dialog. Excel backup/import load the SheetJS library
  from a CDN, so those two need internet access.

## Deploying

The repo includes a `Dockerfile`, a `docker-compose.yml` and a `Caddyfile`. Your data lives in
a Docker volume (SQLite) or in MongoDB, never inside the container image itself.

### Option A — your own server (a small VPS) with a domain name

You need: a server with Docker installed, and a domain whose DNS **A record points at that
server's IP**. Then, in this folder on the server:

```bash
cp .env.example .env
python3 -c "import secrets; print(secrets.token_hex(32))"   # paste the output as JWT_SECRET in .env
# in .env also set:  DOMAIN=crm.yourdomain.com
docker compose up -d --build
```

That's it — Caddy fetches and renews a free HTTPS certificate on its own, and the site is live at
`https://crm.yourdomain.com`. The app refuses to start if `JWT_SECRET` is missing, still the
placeholder, or shorter than 32 characters, so you can't deploy it by accident with forgeable logins.

Day-to-day:

```bash
docker compose logs -f app                         # watch the logs
docker compose up -d --build                       # deploy an update after changing the code
docker compose cp app:/data/tour_crm.db ./backup.db   # back up the database
```

### Option B — a managed host (Render, Railway, Fly.io, ...)

Create a new service **from the Dockerfile** in this folder, and set these environment variables:
`JWT_SECRET` (a long random value). The host supplies HTTPS and the `PORT` the app listens on.

**Give it somewhere durable to keep data** — container disks on these platforms are wiped on every
deploy, so without one of these your accounts and files will disappear:

- attach a **persistent disk/volume mounted at `/data`** (SQLite), *or*
- set `DB_CONNECTION_STRING` to a **MongoDB Atlas** URI — no disk needed. (This is what the
  swappable database layer is for.)

With SQLite, run **a single instance** (don't scale out to several copies).

## Still worth doing before opening signup to the public

- Always serve it over **HTTPS** (Option A does this for you; managed hosts do too) — passwords and
  tokens travel in requests.
- There's no password reset, email verification, or login rate-limiting yet; worth adding
  before opening signup to strangers. If this is just for you and your team, you may want
  to restrict who can sign up.
- Set `CORS_ORIGINS` to your real origin if the front end is ever hosted separately.
