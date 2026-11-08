# My Files — tour-operator file tracker

A web app for a tour operator (Egypt & Dubai) to keep track of files: bookings, payments from companies,
deadlines, tasks, arrivals and departures. Dense one-line rows like a spreadsheet, an Overview of what to do
today, and a Python server that gives **every person their own account and their own private data**.

- **Sign in** with email and password; **reset the password by email**.
- **Everyone has the same access, and sees only their own data.** Every record is stamped with its owner on the
  server; reading, changing or deleting someone else's record returns "not found".
- SQLite out of the box, **MongoDB** by changing one setting.
- Files, hotels/cruises with check-in/out and deadlines, payments as dated % instalments, tasks and history,
  combined destinations, linked Egypt + Dubai files, add-many-files table (type or paste from Excel),
  Excel backup and master-file import, calendar, production report.

## Quick start (on your computer)

```bash
python -m venv .venv && source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env                                   # then put a real JWT_SECRET in it (see below)
uvicorn app.main:app --reload --env-file .env
```

Open <http://127.0.0.1:8000>, choose **Create an account**, and you are in.
API documentation is at `/docs`.

Generate a secret: `python -c "import secrets; print(secrets.token_hex(32))"`.

> Without a mail server set up, "Forgot password?" prints the reset link in the terminal where the server runs
> instead of emailing it. That is fine for local use.

## Accounts, passwords and privacy

| | |
|---|---|
| Passwords | Stored as salted PBKDF2-SHA256 (200,000 rounds). Never returned by the API. |
| Staying signed in | A signed token (`JWT_EXPIRE_DAYS`, default 30) kept in the browser's local storage. |
| Own data only | Every table except `users` has a `userId`, set by the server from the token — never trusted from the request. |
| Wrong password / unknown email | Same message, so nobody can find out who has an account. |
| Too many tries | Sign-in: 8 per account and 40 per address per 15 minutes. Sign-up: 10 an hour per address. Reset requests: 3 an hour per email. |
| Closing sign-ups | `ALLOW_SIGNUP=false` — existing accounts keep working. |

### Password reset

1. **Forgot password?** on the sign-in screen asks for the email. The answer is always the same
   ("if an account exists, a link has been sent"), whether or not the account exists.
2. The email holds a link like `https://crm.example.com/#reset=…`. It works **once**, expires after
   `RESET_TOKEN_MINUTES` (60), and only the newest link works. Only a hash of the token is stored.
3. The link opens a **Choose a new password** screen. After changing it, **every earlier login is signed out**.
4. The address in the link comes from **`APP_BASE_URL`**, never from the request, so a forged `Host` header can't
   point a victim's email at someone else's site. When deployed (`APP_ENV=production`) the server makes no
   reset links until `APP_BASE_URL` is set.

To send real emails set `SMTP_HOST` (plus `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`). Any SMTP
service works. Typical values:

| Service | `SMTP_HOST` | `SMTP_PORT` | `SMTP_USER` / `SMTP_PASSWORD` |
|---|---|---|---|
| Gmail (needs 2-step verification) | `smtp.gmail.com` | `587` | your address / an **app password** |
| SendGrid | `smtp.sendgrid.net` | `587` | `apikey` / the API key |

With no `SMTP_HOST` the link goes to the server log (`docker compose logs app | grep reset`), so the person
running the server can hand it to someone. Anyone who can read the log can use those links.

## Configuration

Everything is an environment variable (see `.env.example`).

| Variable | Default | Meaning |
|---|---|---|
| `JWT_SECRET` | – | **Required.** Long random secret signing logins. Production refuses to start without a real one. |
| `JWT_EXPIRE_DAYS` | `30` | How long a login lasts. |
| `APP_ENV` | `development` | `production` inside Docker. |
| `APP_BASE_URL` | – | Public address for reset links, e.g. `https://crm.example.com`. Required in production. |
| `SMTP_HOST` `SMTP_PORT` `SMTP_USER` `SMTP_PASSWORD` `SMTP_FROM` `SMTP_STARTTLS` | – / `587` / … / `true` | Mail server for reset emails. |
| `RESET_TOKEN_MINUTES` | `60` | How long a reset link works. |
| `ALLOW_SIGNUP` | `true` | `false` closes new sign-ups. |
| `DB_CONNECTION_STRING` | `data/tour_crm.db` | A file path = SQLite. `mongodb://…` or `mongodb+srv://…` = MongoDB. |
| `CORS_ORIGINS` | `*` | Only if the web app is hosted separately from the API. |
| `DOMAIN` | `localhost` | Docker only: the domain Caddy gets an HTTPS certificate for. |

## Deploying

The repository has a `Dockerfile`, a `docker-compose.yml` and a `Caddyfile`.

### On your own server (a small VPS, with a domain)

You need Docker on the server and a domain whose DNS **A record points at the server**. In this folder:

```bash
cp .env.example .env
python3 -c "import secrets; print(secrets.token_hex(32))"     # paste as JWT_SECRET in .env
# in .env also set:  DOMAIN=crm.yourdomain.com
#                    APP_BASE_URL=https://crm.yourdomain.com
#                    SMTP_HOST / SMTP_USER / SMTP_PASSWORD / SMTP_FROM   (for reset emails)
docker compose up -d --build
```

Caddy gets and renews the HTTPS certificate by itself. The app refuses to start if `JWT_SECRET` is missing, still
the placeholder, or shorter than 32 characters. The startup log says how reset links will be delivered
(`docker compose logs app`).

```bash
docker compose logs -f app                              # watch the logs
docker compose up -d --build                            # deploy an update
docker compose cp app:/data/tour_crm.db ./backup.db     # copy the database out
```

### On a managed host (Render, Railway, Fly.io…)

Create a service **from the Dockerfile** and set `JWT_SECRET`, `APP_BASE_URL` and the `SMTP_*` variables. The host
provides HTTPS and the port. **Container disks are wiped on every deploy**, so give it somewhere to keep data:
a **persistent disk mounted at `/data`** (SQLite), *or* set `DB_CONNECTION_STRING` to a **MongoDB Atlas** URI.
With SQLite run **one instance** only.

## Your data, backups and moving over

**Account → Download all my data (JSON)** saves everything you own as one file; **Import data from a backup
(JSON)** adds a backup to your account. Ids are re-issued and links between records are rebuilt; a file whose
number you already have is skipped, so importing twice is harmless. (`GET /api/export` and `POST /api/import`
do the same through the API.)

**Coming from the single-user version that runs inside Claude:** open it, tap the cloud button (**Your data**)
→ *Download all my data*, sign in here, and import that file.

## Tests

```bash
pip install -r requirements-dev.txt
python test_backend.py          # storage, ownership, isolation
python test_auth.py             # sign-up/in, password reset (incl. a fake mail server), limits, import/export

cd frontend-tests && npm install
npm test                        # the web app in a simulated browser
npm run test:e2e                # starts the real server, then signs up, resets a password, imports a backup…
```

GitHub Actions runs the same on every push (`.github/workflows/tests.yml`).

## Layout

```
app/
  main.py            API: files, bookings, payments, tasks, history, export/import, /health; serves frontend/
  models.py          document shapes (extra fields are kept)
  database.py        the shared Database, chosen by DB_CONNECTION_STRING
  db/                SQLite and MongoDB behind one interface
  auth/              sign-up, login, password reset, rate limiting, email sending
frontend/index.html  the whole web app (one file)
frontend-tests/      browser-simulation tests and the end-to-end run
test_backend.py  test_auth.py
Dockerfile  docker-compose.yml  Caddyfile  .env.example
```

## Good to know

- **HTTPS matters**: passwords and login tokens travel in requests. The Docker setup gives you HTTPS; plain
  `uvicorn` on the internet does not.
- The login token lives in the browser's local storage, which is normal for this kind of app but means a script
  injected into the page could read it. The app builds its own HTML with escaping throughout.
- Rate limits are counted in the server process. Behind Caddy they use the real client address; don't expose the
  app port directly if you rely on them.
- There are no roles or admin screen: everyone is equal and sees only their own files.
- The MongoDB backend is covered by tests against an in-memory stand-in, not a live server.
- `frontend/index.html` also works as a single-user copy inside Claude (it detects the `claude` object there and
  uses Claude's storage with no sign-in). Everywhere else it talks to this server.
