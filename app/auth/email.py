"""Sending the password-reset email.

Configure a mail server with SMTP_HOST (+ SMTP_PORT, SMTP_USER, SMTP_PASSWORD, SMTP_FROM) and
reset links are emailed. With no SMTP_HOST set, nothing is emailed; the link is written to the
server log instead, so whoever runs the server can still hand it to a user. Either way the
person asking for the reset is never told the link — it only ever travels by email or by log.
"""

import logging
import os
import smtplib
import ssl
from email.message import EmailMessage

# Uvicorn's own logger, so these lines show up in `docker compose logs` / the console.
log = logging.getLogger("uvicorn.error")


def reset_ttl_minutes() -> int:
    try:
        return max(1, int(os.environ.get("RESET_TOKEN_MINUTES", "60")))
    except ValueError:
        return 60


def smtp_configured() -> bool:
    return bool(os.environ.get("SMTP_HOST", "").strip())


def describe_reset_setup() -> str:
    """One line for the startup log saying how reset links will be delivered."""
    how = "emailed via SMTP" if smtp_configured() else "written to this log (no SMTP_HOST set)"
    note = ""
    if os.environ.get("APP_ENV", "development").lower() == "production" and not os.environ.get("APP_BASE_URL", "").strip():
        note = " — BUT APP_BASE_URL is not set, so reset links are disabled until it is"
    return f"Password reset links will be {how}{note}."


def send_password_reset(to_email: str, link: str) -> None:
    minutes = reset_ttl_minutes()
    if not smtp_configured():
        log.warning(
            "PASSWORD RESET for %s (no SMTP configured; link valid %d min): %s", to_email, minutes, link
        )
        return

    try:
        host = os.environ["SMTP_HOST"].strip()
        port = int(os.environ.get("SMTP_PORT", "587"))
        user = os.environ.get("SMTP_USER", "").strip()
        password = os.environ.get("SMTP_PASSWORD", "")
        sender = (os.environ.get("SMTP_FROM") or user).strip()
        if not sender:
            raise RuntimeError("set SMTP_FROM (or SMTP_USER) so the email has a sender address")

        msg = EmailMessage()
        msg["Subject"] = "Reset your password"
        msg["From"] = sender
        msg["To"] = to_email
        msg.set_content(
            "Someone asked to reset the password for your account.\n\n"
            f"Choose a new password here (the link works once and expires in {minutes} minutes):\n\n"
            f"{link}\n\n"
            "If that wasn't you, ignore this email — your password stays exactly as it is."
        )

        context = ssl.create_default_context()
        if port == 465:
            server = smtplib.SMTP_SSL(host, port, timeout=15, context=context)
        else:
            server = smtplib.SMTP(host, port, timeout=15)
        try:
            if port != 465 and os.environ.get("SMTP_STARTTLS", "true").lower() != "false":
                server.starttls(context=context)
            if user:
                server.login(user, password)
            server.send_message(msg)
        finally:
            try:
                server.quit()
            except Exception:
                pass
    except Exception:
        # Never surface this to the caller (it would reveal whether the account exists).
        log.exception("Could not send the password reset email to %s", to_email)
