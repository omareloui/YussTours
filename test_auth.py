"""Auth, password reset, rate limiting and export/import tests (run: python test_auth.py)."""
import logging, os, re, socketserver, tempfile, threading, time

TMP = tempfile.mkdtemp()
os.environ["DB_CONNECTION_STRING"] = os.path.join(TMP, "auth.db")
os.environ["JWT_SECRET"] = "x" * 48
os.environ["RATE_LIMIT_DISABLED"] = "1"
for k in ("APP_ENV", "APP_BASE_URL", "SMTP_HOST", "ALLOW_SIGNUP"):
    os.environ.pop(k, None)

from fastapi.testclient import TestClient  # noqa: E402
from app.auth.ratelimit import limiter  # noqa: E402
from app.database import db  # noqa: E402
from app.main import app  # noqa: E402

client = TestClient(app)
PW = "correct-horse-1"
fails = 0


def check(name, cond, extra=""):
    global fails
    print(("PASS " if cond else "FAIL ") + name + ("" if cond or not extra else "  -> " + str(extra)))
    if not cond:
        fails += 1


class Capture(logging.Handler):
    def __init__(self):
        super().__init__(); self.lines = []
    def emit(self, record): self.lines.append(record.getMessage())
cap = Capture(); logging.getLogger("uvicorn.error").addHandler(cap)
def links(): return [m for l in cap.lines for m in re.findall(r"(https?://\S+/#reset=[A-Za-z0-9_\-]+)", l)]
def token_of(link): return link.split("#reset=")[1]

def signup(email, pw=PW):
    r = client.post("/api/auth/signup", json={"email": email, "password": pw}); assert r.status_code == 200, r.text
    return {"Authorization": "Bearer " + r.json()["access_token"]}
def login(email, pw): return client.post("/api/auth/login", json={"email": email, "password": pw})

# ---------------- config + sign-up ----------------
cfg = client.get("/api/auth/config").json()
check("config: sign-up open, no mail server set", cfg == {"signupOpen": True, "emailConfigured": False}, cfg)
amira = signup("amira@example.com"); omar = signup("omar@example.com")
check("same error for wrong password and unknown email", login("amira@example.com", "nope-nope-1").json() == login("ghost@example.com", "nope-nope-1").json())
check("security headers are on every response", client.get("/health").headers.get("x-content-type-options") == "nosniff" and client.get("/health").headers.get("x-frame-options") == "DENY")
os.environ["ALLOW_SIGNUP"] = "false"
check("sign-ups can be closed", client.post("/api/auth/signup", json={"email": "late@example.com", "password": PW}).status_code == 403 and client.get("/api/auth/config").json()["signupOpen"] is False)
os.environ.pop("ALLOW_SIGNUP")

# ---------------- forgot / reset ----------------
GENERIC = "If an account exists for that email, a reset link has been sent."
r_unknown = client.post("/api/auth/forgot-password", json={"email": "ghost@example.com"})
r_known = client.post("/api/auth/forgot-password", json={"email": "amira@example.com"})
check("forgot: same reply whether or not the account exists", r_unknown.status_code == r_known.status_code == 200 and r_unknown.json() == r_known.json() == {"message": GENERIC})
check("forgot: nothing is made for an unknown email", len(db.find("password_resets", {})) == 1)
check("forgot: with no mail server the link goes to the server log", len(links()) == 1 and links()[0].startswith("http://testserver/#reset="), cap.lines[-2:])
tok1 = token_of(links()[0]); rec = db.find("password_resets", {})[0]
check("only a hash of the token is stored, never the token", tok1 not in str(rec) and len(rec["tokenHash"]) == 64)
check("the link expires in an hour by default", 3_590_000 < rec["expiresAt"] - rec["createdAt"] <= 3_600_000)
client.post("/api/auth/forgot-password", json={"email": "amira@example.com"})
check("asking again within a minute sends nothing new", len(links()) == 1 and len(db.find("password_resets", {})) == 1)
db.update("password_resets", rec["id"], {"createdAt": rec["createdAt"] - 120_000})
client.post("/api/auth/forgot-password", json={"email": "amira@example.com"})
tok2 = token_of(links()[-1])
check("after the cooldown a new link is issued", len(links()) == 2 and tok2 != tok1)
check("...and only the newest link works", client.post("/api/auth/reset-password", json={"token": tok1, "password": "brand-new-pass1"}).status_code == 400)

check("reset: a wrong token is refused", client.post("/api/auth/reset-password", json={"token": "nonsense", "password": "brand-new-pass1"}).status_code == 400)
check("reset: a short password is refused (and the link is kept)", client.post("/api/auth/reset-password", json={"token": tok2, "password": "short"}).status_code == 422 and len(db.find("password_resets", {})) == 1)
before_me = client.get("/api/auth/me", headers=amira).status_code
r = client.post("/api/auth/reset-password", json={"token": tok2, "password": "brand-new-pass1"})
check("reset: the right link changes the password", r.status_code == 200 and "changed" in r.json()["message"], r.text)
check("reset: the old password stops working, the new one works", login("amira@example.com", PW).status_code == 401 and login("amira@example.com", "brand-new-pass1").status_code == 200)
check("reset: a login from before the reset is signed out", before_me == 200 and client.get("/api/auth/me", headers=amira).status_code == 401)
check("reset: someone else's login is not affected", client.get("/api/auth/me", headers=omar).status_code == 200)
check("reset: the link works only once", client.post("/api/auth/reset-password", json={"token": tok2, "password": "another-pass-22"}).status_code == 400 and len(db.find("password_resets", {})) == 0)
time.sleep(1.1)
amira = {"Authorization": "Bearer " + login("amira@example.com", "brand-new-pass1").json()["access_token"]}
check("reset: a login made after the reset works", client.get("/api/auth/me", headers=amira).status_code == 200)

client.post("/api/auth/forgot-password", json={"email": "omar@example.com"}); tok3 = token_of(links()[-1])
db.update("password_resets", db.find("password_resets", {})[0]["id"], {"expiresAt": int(time.time() * 1000) - 1000})
check("an expired link is refused", client.post("/api/auth/reset-password", json={"token": tok3, "password": "brand-new-pass1"}).status_code == 400)

# ---------------- change password (signed in) ----------------
CP = "/api/auth/change-password"
layla = signup("layla@example.com"); layla_other = {"Authorization": "Bearer " + login("layla@example.com", PW).json()["access_token"]}
check("change: needs a login", client.post(CP, json={"current_password": PW, "new_password": "fresh-pass-77"}).status_code == 401)
r = client.post(CP, json={"current_password": "wrong-wrong-1", "new_password": "fresh-pass-77"}, headers=layla)
check("change: a wrong current password is refused with 400 (not 401, which would sign the app out)", r.status_code == 400 and client.get("/api/auth/me", headers=layla).status_code == 200, r.text)
check("change: a short new password is refused", client.post(CP, json={"current_password": PW, "new_password": "short"}, headers=layla).status_code == 422)
check("change: the same password again is refused", client.post(CP, json={"current_password": PW, "new_password": PW}, headers=layla).status_code == 400)
client.post("/api/auth/forgot-password", json={"email": "layla@example.com"}); layla_tok = token_of(links()[-1])
r = client.post(CP, json={"current_password": PW, "new_password": "fresh-pass-77"}, headers=layla)
check("change: the right current password changes it and returns a new login", r.status_code == 200 and r.json()["access_token"] and r.json()["user"]["email"] == "layla@example.com", r.text)
layla_new = {"Authorization": "Bearer " + r.json()["access_token"]}
check("change: the new login works straight away", client.get("/api/auth/me", headers=layla_new).status_code == 200)
check("change: logins from before the change are signed out", client.get("/api/auth/me", headers=layla).status_code == 401 and client.get("/api/auth/me", headers=layla_other).status_code == 401)
check("change: the old password stops working, the new one works", login("layla@example.com", PW).status_code == 401 and login("layla@example.com", "fresh-pass-77").status_code == 200)
check("change: an outstanding reset link no longer works", client.post("/api/auth/reset-password", json={"token": layla_tok, "password": "sneaky-pass-11"}).status_code == 400)
check("change: someone else's login is not affected", client.get("/api/auth/me", headers=omar).status_code == 200)

# ---------------- the link can't be pointed at someone else's site ----------------
os.environ["APP_BASE_URL"] = "https://crm.example.com/"
n = len(links()); client.post("/api/auth/forgot-password", json={"email": "amira@example.com"}, headers={"Host": "evil.example"})
check("the link uses APP_BASE_URL, not the Host header", len(links()) == n + 1 and links()[-1].startswith("https://crm.example.com/#reset="), links()[-1])
os.environ.pop("APP_BASE_URL"); os.environ["APP_ENV"] = "production"
before = len(db.find("password_resets", {})); n = len(links())
client.post("/api/auth/forgot-password", json={"email": "omar@example.com"}, headers={"Host": "evil.example"})
check("in production with no APP_BASE_URL no link is made at all", len(links()) == n and len(db.find("password_resets", {})) == before)
os.environ.pop("APP_ENV")

# ---------------- real email through SMTP ----------------
MESSAGES = []
class SMTPHandler(socketserver.StreamRequestHandler):
    def handle(self):
        self.wfile.write(b"220 test ESMTP\r\n"); data, body = False, []
        for raw in self.rfile:
            line = raw.decode("utf-8", "replace").rstrip("\r\n")
            if data:
                if line == ".": data = False; MESSAGES.append("\n".join(body)); body = []; self.wfile.write(b"250 OK\r\n")
                else: body.append(line[1:] if line.startswith("..") else line)
                continue
            up = line.upper()
            if up.startswith(("EHLO", "HELO")): self.wfile.write(b"250 test\r\n")
            elif up == "DATA": data = True; self.wfile.write(b"354 go\r\n")
            elif up == "QUIT": self.wfile.write(b"221 bye\r\n"); break
            else: self.wfile.write(b"250 OK\r\n")
class Srv(socketserver.ThreadingTCPServer): allow_reuse_address = True
srv = Srv(("127.0.0.1", 0), SMTPHandler); threading.Thread(target=srv.serve_forever, daemon=True).start()
os.environ.update(SMTP_HOST="127.0.0.1", SMTP_PORT=str(srv.server_address[1]), SMTP_STARTTLS="false", SMTP_FROM="My Files <noreply@example.com>")
check("config: now says a mail server is set up", client.get("/api/auth/config").json()["emailConfigured"] is True)
for rr in db.find("password_resets", {}): db.delete("password_resets", rr["id"])
n = len(links()); client.post("/api/auth/forgot-password", json={"email": "amira@example.com"}); time.sleep(0.4)
check("the reset link is emailed", len(MESSAGES) == 1 and "Reset your password" in MESSAGES[0] and re.search(r"http://testserver/#reset=[A-Za-z0-9_\-]+", MESSAGES[0]) and "To: amira@example.com" in MESSAGES[0], MESSAGES[:1])
check("...and not written to the log when mail is set up", len(links()) == n)
check("the email says the link works once and for how long", "works once" in MESSAGES[0] and "60 minutes" in MESSAGES[0])
srv.shutdown()
for k in ("SMTP_HOST", "SMTP_PORT", "SMTP_STARTTLS", "SMTP_FROM"): os.environ.pop(k, None)

# ---------------- rate limiting ----------------
os.environ.pop("RATE_LIMIT_DISABLED"); limiter.reset()
codes = [login("amira@example.com", "wrong-wrong-1").status_code for _ in range(9)]
check("login: after 8 tries on one account the 9th is refused", codes[:8] == [401] * 8 and codes[8] == 429, codes)
r = login("amira@example.com", "wrong-wrong-1")
check("...with a Retry-After hint", r.status_code == 429 and int(r.headers["retry-after"]) > 0)
limiter.reset()
codes = [client.post("/api/auth/forgot-password", json={"email": "amira@example.com"}).status_code for _ in range(4)]
check("forgot: a mailbox can be asked 3 times an hour, then 429", codes == [200, 200, 200, 429], codes)
limiter.reset()
codes = [client.post("/api/auth/signup", json={"email": f"bulk{i}@example.com", "password": PW}).status_code for i in range(11)]
check("signup: 10 an hour from one address, then 429", codes[:10] == [200] * 10 and codes[10] == 429, codes)
os.environ["RATE_LIMIT_DISABLED"] = "1"; limiter.reset()

# ---------------- the data models accept what the app really sends ----------------
r = client.post("/api/files", json={"fileNo": "N1", "pax": 2.5, "cancelledDate": None, "groupStatus": None, "airportSign": None, "destinations": [{"code": "egypt"}]}, headers=amira)
check("a file with decimal pax and nulls saves", r.status_code == 200 and r.json()["pax"] == 2.5 and r.json()["cancelledDate"] == "" and r.json()["destinations"] == [{"code": "egypt"}], r.text)

# ---------------- export / import ----------------
def mk(coll, body, h): r = client.post(f"/api/{coll}", json=body, headers=h); assert r.status_code == 200, r.text; return r.json()
b = {"Authorization": "Bearer " + login("omar@example.com", PW).json()["access_token"]}
f1 = mk("files", {"fileNo": "SE-1", "company": "Julia", "country": "egypt"}, b)
f2 = mk("files", {"fileNo": "S-2", "company": "Julia", "country": "dubai", "linkedFileId": f1["id"]}, b)
client.patch(f"/api/files/{f1['id']}", json={"linkedFileId": f2["id"]}, headers=b)
mk("bookings", {"fileId": f1["id"], "name": "Hilton", "checkIn": "2027-01-01"}, b)
mk("payments", {"fileId": f1["id"], "percent": 30, "dueDate": "2027-01-05"}, b)
mk("tasks", {"fileId": f2["id"], "title": "Contact guest", "autoDest": "jordan"}, b)
mk("history", {"fileId": f2["id"], "text": "Created"}, b)
exp = client.get("/api/export", headers=b).json()
check("export: everything you own, in one document, without user ids", exp["format"] == "tour-crm-data" and [len(exp["collections"][c]) for c in ("files", "bookings", "payments", "tasks", "history")] == [2, 1, 1, 1, 1] and "userId" not in str(exp))
check("export needs a login", client.get("/api/export").status_code == 401)

cara = signup("cara@example.com")
r = client.post("/api/import", json=exp, headers=cara).json()
check("import: files and their bookings, payments, tasks and history arrive", r["imported"] == {"files": 2, "bookings": 1, "payments": 1, "tasks": 1, "history": 1}, r)
mine = client.get("/api/files", headers=cara).json(); ids = {f["id"] for f in mine}
check("import: records get new ids and belong to the importer", len(mine) == 2 and ids.isdisjoint({f1["id"], f2["id"]}))
byno = {f["fileNo"]: f for f in mine}
check("import: the link between the two files is rebuilt on the new ids", byno["SE-1"]["linkedFileId"] == byno["S-2"]["id"] and byno["S-2"]["linkedFileId"] == byno["SE-1"]["id"])
bk = client.get("/api/bookings", headers=cara).json()[0]; tk = client.get("/api/tasks", headers=cara).json()[0]
check("import: children point at the new files and keep their extra fields", bk["fileId"] == byno["SE-1"]["id"] and bk["checkIn"] == "2027-01-01" and tk["fileId"] == byno["S-2"]["id"] and tk["autoDest"] == "jordan")
r = client.post("/api/import", json=exp, headers=cara).json()
check("import: doing it twice adds nothing", r["imported"]["files"] == 0 and r["skipped"]["existingFiles"] == 2 and len(client.get("/api/files", headers=cara).json()) == 2 and len(client.get("/api/bookings", headers=cara).json()) == 1, r)
check("import: the original owner's data is untouched", len(client.get("/api/files", headers=b).json()) == 2 and client.get("/api/files", headers=b).json()[0]["id"] in {f1["id"], f2["id"]})
junk = {"collections": {"files": [{"id": "a", "fileNo": "OK-1"}, "not a file", {"id": "b", "fileNo": "BAD", "pax": "many"}], "bookings": [{"fileId": "zzz", "name": "orphan"}, {"fileId": "a", "name": "fine"}]}}
r = client.post("/api/import", json=junk, headers=cara).json()
check("import: bad rows and orphans are skipped, good ones still land", r["imported"]["files"] == 1 and r["imported"]["bookings"] == 1 and r["skipped"]["invalid"] == 2 and r["skipped"]["orphans"] == 1, r)
check("import: something that is not a backup is refused", client.post("/api/import", json={"hello": 1}, headers=cara).status_code == 400 and client.post("/api/import", json=exp).status_code == 401)

print("\nALL AUTH CHECKS PASSED" if not fails else f"\n{fails} CHECK(S) FAILED")
raise SystemExit(1 if fails else 0)
