#!/usr/bin/env python3
"""Local dev mail server: catches every email the app sends and shows it in a web inbox.

    python scripts/dev_mail_server.py            # SMTP on :2525, inbox on http://localhost:8025

- SMTP accepts any username/password (AUTH PLAIN / LOGIN), no TLS. Nothing is
  ever delivered anywhere; messages are saved under backend/.devmail/.
- The inbox can simulate a prospect replying to any email. The reply is posted
  to the backend's dev-only endpoint, which records it exactly like a real
  detected reply, so the AI reply agent runs and any answer it sends shows up here.

Standard library only. For local development; never expose it.
"""

from __future__ import annotations

import argparse
import asyncio
import base64
import email
import email.policy
import html
import json
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from email.utils import parseaddr
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

STORE = Path(__file__).resolve().parent.parent / ".devmail"


# ----------------------------------------------------------------- storage


def save_message(raw: bytes, *, mail_from: str, rcpt_to: list[str], direction: str = "out") -> str:
    STORE.mkdir(exist_ok=True)
    msg_id = f"{time.time_ns()}-{uuid.uuid4().hex[:8]}"
    (STORE / f"{msg_id}.eml").write_bytes(raw)
    (STORE / f"{msg_id}.json").write_text(json.dumps({
        "mail_from": mail_from, "rcpt_to": rcpt_to, "direction": direction, "received": time.time(),
    }))
    return msg_id


def load(msg_id: str):
    raw = (STORE / f"{msg_id}.eml").read_bytes()
    meta = json.loads((STORE / f"{msg_id}.json").read_text())
    return email.message_from_bytes(raw, policy=email.policy.default), meta


def list_messages() -> list[str]:
    if not STORE.exists():
        return []
    return sorted((p.stem for p in STORE.glob("*.eml")), reverse=True)


def bodies(msg) -> tuple[str, str]:
    text = html_part = ""
    for part in msg.walk():
        if part.is_multipart():
            continue
        ctype = part.get_content_type()
        try:
            content = part.get_content()
        except Exception:
            continue
        if ctype == "text/plain" and not text:
            text = content
        elif ctype == "text/html" and not html_part:
            html_part = content
    return text, html_part


# -------------------------------------------------------------------- SMTP


class SMTPSession:
    def __init__(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter):
        self.r, self.w = reader, writer
        self.reset()

    def reset(self):
        self.mail_from, self.rcpt_to = "", []

    async def send(self, line: str):
        self.w.write((line + "\r\n").encode())
        await self.w.drain()

    async def readline(self) -> str:
        data = await self.r.readline()
        if not data:
            raise ConnectionResetError
        return data.decode(errors="replace").rstrip("\r\n")

    async def run(self):
        await self.send("220 dev-mail ESMTP ready")
        while True:
            line = await self.readline()
            cmd, _, arg = line.partition(" ")
            cmd = cmd.upper()
            if cmd == "EHLO":
                await self.send("250-dev-mail")
                await self.send("250-AUTH PLAIN LOGIN")
                await self.send("250-SIZE 52428800")
                await self.send("250 8BITMIME")
            elif cmd == "HELO":
                await self.send("250 dev-mail")
            elif cmd == "AUTH":
                mech, _, initial = arg.partition(" ")
                if mech.upper() == "LOGIN":
                    await self.send("334 " + base64.b64encode(b"Username:").decode())
                    await self.readline()
                    await self.send("334 " + base64.b64encode(b"Password:").decode())
                    await self.readline()
                elif not initial:
                    await self.send("334 ")
                    await self.readline()
                await self.send("235 2.7.0 Authentication successful (dev server accepts anything)")
            elif cmd == "MAIL":
                self.mail_from = parseaddr(arg.split(":", 1)[-1].split(" ")[0])[1]
                await self.send("250 OK")
            elif cmd == "RCPT":
                self.rcpt_to.append(parseaddr(arg.split(":", 1)[-1])[1])
                await self.send("250 OK")
            elif cmd == "DATA":
                await self.send("354 End data with <CR><LF>.<CR><LF>")
                lines = []
                while True:
                    raw = await self.r.readline()
                    if raw in (b".\r\n", b".\n") or not raw:
                        break
                    lines.append(raw[1:] if raw.startswith(b"..") else raw)
                msg_id = save_message(b"".join(lines), mail_from=self.mail_from, rcpt_to=self.rcpt_to)
                print(f"[smtp] {self.mail_from} -> {', '.join(self.rcpt_to)} ({msg_id})", flush=True)
                self.reset()
                await self.send("250 OK: queued")
            elif cmd == "RSET":
                self.reset()
                await self.send("250 OK")
            elif cmd == "NOOP":
                await self.send("250 OK")
            elif cmd == "QUIT":
                await self.send("221 Bye")
                break
            elif cmd == "STARTTLS":
                await self.send("454 TLS not available on the dev server (use encryption: none)")
            else:
                await self.send("502 Command not implemented")


async def smtp_main(port: int):
    async def handle(reader, writer):
        try:
            await SMTPSession(reader, writer).run()
        except (ConnectionResetError, asyncio.IncompleteReadError):
            pass
        finally:
            writer.close()

    server = await asyncio.start_server(handle, "127.0.0.1", port)
    async with server:
        await server.serve_forever()


# --------------------------------------------------------------------- web

QUICK_REPLIES = {
    "Interested": "Sounds interesting, tell me more.",
    "Proposes a time": "Sure, can you do Thursday at 2pm ET?",
    "Question": "Does this work with HubSpot?",
    "Objection": "We already use an in-house tool for this.",
    "Not interested": "Not interested, thanks.",
    "Out of office": "I am out of the office until next Monday with limited access to email.",
    "Unsubscribe": "Please remove me from your list.",
}

CSS = """
body{font:14px/1.5 -apple-system,system-ui,sans-serif;margin:0;color:#111;background:#fafafa}
header{padding:14px 24px;background:#111;color:#fff;display:flex;gap:16px;align-items:center}
header a{color:#fff}main{max-width:1000px;margin:0 auto;padding:20px}
table{width:100%;border-collapse:collapse;background:#fff;border:1px solid #eee;border-radius:8px}
td,th{padding:10px 12px;border-bottom:1px solid #f0f0f0;text-align:left;vertical-align:top}
tr:hover td{background:#fffbea}a{color:#b45309;text-decoration:none}
.tag{font-size:11px;padding:2px 8px;border-radius:999px;background:#eef2ff;color:#3730a3}
.in{background:#ecfdf5;color:#065f46}.card{background:#fff;border:1px solid #eee;border-radius:8px;padding:16px;margin-bottom:16px}
pre{white-space:pre-wrap;font:13px/1.5 ui-monospace,monospace;margin:0}
textarea{width:100%;min-height:90px;font:inherit;padding:8px;box-sizing:border-box}
button{background:#111;color:#fff;border:0;border-radius:6px;padding:8px 14px;cursor:pointer}
.chip{background:#fff;color:#111;border:1px solid #ddd;margin:0 6px 6px 0;padding:4px 10px}
.muted{color:#777;font-size:12px}iframe{width:100%;min-height:320px;border:1px solid #eee;border-radius:6px;background:#fff}
.ok{background:#ecfdf5;border-color:#a7f3d0}.err{background:#fef2f2;border-color:#fecaca}
"""


def page(title: str, body: str) -> bytes:
    return (
        f"<!doctype html><html><head><meta charset=utf-8><title>{html.escape(title)}</title>"
        f"<style>{CSS}</style></head><body><header><b>Dev mail</b><a href='/'>Inbox</a>"
        f"<span class=muted>Nothing here is delivered. SMTP localhost:{SMTP_PORT} · any login · encryption none</span>"
        f"</header><main>{body}</main></body></html>"
    ).encode()


class Web(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def _send(self, body: bytes, status: int = 200, ctype: str = "text/html; charset=utf-8"):
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = urllib.parse.urlparse(self.path)
        if path.path == "/":
            return self._send(self.inbox())
        if path.path.startswith("/m/"):
            flash = urllib.parse.parse_qs(path.query).get("flash", [""])[0]
            return self._send(self.message(path.path[3:], flash))
        self._send(b"not found", 404, "text/plain")

    def do_POST(self):
        path = urllib.parse.urlparse(self.path).path
        length = int(self.headers.get("Content-Length") or 0)
        form = urllib.parse.parse_qs(self.rfile.read(length).decode())
        if path == "/clear":
            for p in STORE.glob("*"):
                p.unlink()
            return self.redirect("/")
        if path.startswith("/m/") and path.endswith("/reply"):
            msg_id = path[3:-6]
            ok, info = self.simulate_reply(msg_id, (form.get("body") or [""])[0])
            flash = ("ok:" if ok else "err:") + info
            return self.redirect(f"/m/{msg_id}?flash={urllib.parse.quote(flash)}")
        self._send(b"not found", 404, "text/plain")

    def redirect(self, to: str):
        self.send_response(303)
        self.send_header("Location", to)
        self.end_headers()

    def inbox(self) -> bytes:
        rows = []
        for msg_id in list_messages():
            try:
                msg, meta = load(msg_id)
            except Exception:
                continue
            tag = "<span class='tag in'>prospect reply</span>" if meta.get("direction") == "in" else "<span class=tag>sent by app</span>"
            when = time.strftime("%b %d %H:%M:%S", time.localtime(meta.get("received", 0)))
            rows.append(
                f"<tr><td>{tag}</td><td>{html.escape(str(msg.get('From', '')))}</td>"
                f"<td>{html.escape(', '.join(meta.get('rcpt_to') or []) or str(msg.get('To', '')))}</td>"
                f"<td><a href='/m/{msg_id}'>{html.escape(str(msg.get('Subject', '(no subject)')))}</a></td>"
                f"<td class=muted>{when}</td></tr>"
            )
        table = (
            "<table><tr><th></th><th>From</th><th>To</th><th>Subject</th><th>Time</th></tr>"
            + "".join(rows) + "</table>"
            if rows else "<div class=card>No emails yet. Connect an SMTP mailbox pointing at "
            f"<b>localhost:{SMTP_PORT}</b> and let the agent send.</div>"
        )
        return page("Dev mail", (
            "<div style='display:flex;justify-content:space-between;align-items:center'>"
            f"<h2>Inbox ({len(rows)})</h2><form method=post action=/clear><button class=chip>Clear all</button></form></div>"
            "<script>setTimeout(()=>location.reload(),5000)</script>" + table
        ))

    def message(self, msg_id: str, flash: str) -> bytes:
        try:
            msg, meta = load(msg_id)
        except FileNotFoundError:
            return page("Not found", "<p>Message not found.</p>")
        text, html_body = bodies(msg)
        headers = "".join(
            f"<div><b>{h}:</b> {html.escape(str(msg.get(h, '')))}</div>"
            for h in ("From", "To", "Subject", "Date", "Message-ID", "In-Reply-To")
            if msg.get(h)
        )
        view = (
            f"<iframe sandbox srcdoc=\"{html.escape(html_body, quote=True)}\"></iframe>"
            if html_body else f"<pre>{html.escape(text)}</pre>"
        )
        note = ""
        if flash:
            kind, _, info = flash.partition(":")
            note = f"<div class='card {'ok' if kind == 'ok' else 'err'}'>{html.escape(info)}</div>"
        reply = ""
        if meta.get("direction") != "in":
            chips = "".join(
                f"<button type=button class=chip onclick=\"document.getElementById('b').value={json.dumps(v)}\">{k}</button>"
                for k, v in QUICK_REPLIES.items()
            )
            reply = (
                "<div class=card><h3 style='margin-top:0'>Simulate the prospect replying</h3>"
                "<p class=muted>Posts the reply to the backend as if it was detected in the mailbox. "
                "The AI reply agent then classifies it and may answer; its answer lands in this inbox.</p>"
                f"<form method=post action='/m/{msg_id}/reply'>{chips}"
                "<textarea id=b name=body placeholder='Type the prospect reply...'></textarea>"
                "<p><button>Send reply as prospect</button></p></form></div>"
            )
        return page(str(msg.get("Subject", "")), note + f"<div class=card>{headers}</div><div class=card>{view}</div>{reply}")

    def simulate_reply(self, msg_id: str, body: str) -> tuple[bool, str]:
        body = (body or "").strip()
        if not body:
            return False, "Type a reply first."
        msg, meta = load(msg_id)
        prospect = (meta.get("rcpt_to") or [parseaddr(str(msg.get("To", "")))[1]])[0]
        sender = parseaddr(str(msg.get("From", "")))[1]
        subject = str(msg.get("Subject", ""))
        subject = subject if subject.lower().startswith("re:") else f"Re: {subject}"
        payload = {
            "in_reply_to": str(msg.get("Message-ID", "")),
            "to_email": sender,
            "from_email": prospect,
            "subject": subject,
            "body": body,
        }
        req = urllib.request.Request(
            f"{BACKEND}/api/dev/mail/inbound/",
            data=json.dumps(payload).encode(),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=120) as resp:
                result = json.loads(resp.read() or b"{}")
        except urllib.error.HTTPError as exc:
            return False, f"Backend refused the reply ({exc.code}): {exc.read().decode()[:300]}"
        except urllib.error.URLError as exc:
            return False, f"Could not reach the backend at {BACKEND}: {exc.reason}"
        # Keep a copy of the simulated reply in the inbox for context.
        raw = (
            f"From: {prospect}\r\nTo: {sender}\r\nSubject: {subject}\r\n"
            f"In-Reply-To: {payload['in_reply_to']}\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n{body}\r\n"
        ).encode()
        save_message(raw, mail_from=prospect, rcpt_to=[sender], direction="in")
        triage = result.get("triage") or {}
        if triage:
            return True, (
                f"Reply recorded. Agent decision: intent={triage.get('intent') or '?'}, "
                f"action={triage.get('action') or '?'}. {triage.get('summary') or ''} {triage.get('error') or ''}"
            ).strip()
        return True, "Reply recorded. The agent is processing it."


SMTP_PORT = 2525
BACKEND = "http://localhost:8100"


def main():
    global SMTP_PORT, BACKEND
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--smtp-port", type=int, default=2525)
    parser.add_argument("--web-port", type=int, default=8025)
    parser.add_argument("--backend", default="http://localhost:8100")
    args = parser.parse_args()
    SMTP_PORT, BACKEND = args.smtp_port, args.backend.rstrip("/")

    web = ThreadingHTTPServer(("127.0.0.1", args.web_port), Web)
    threading.Thread(target=web.serve_forever, daemon=True).start()
    print(f"Dev mail: SMTP on localhost:{SMTP_PORT}, inbox at http://localhost:{args.web_port}", flush=True)
    asyncio.run(smtp_main(SMTP_PORT))


if __name__ == "__main__":
    main()
