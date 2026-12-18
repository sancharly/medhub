"""Makes the doctor and the patient the viewer specs need on a started stack (TASK-255), and completes
T246_DIR/creds.json, which upload.py and the specs read: {"password", "sysadmin", "doctor", "patient"}, one
password for the three accounts. The first system administrator (bootstrap-admin.py) must already be in
creds.json. Each account is created through the API as that administrator and activated with the link the
stack mails to the mail sink (T111_MAIL_DIR). Dev tooling for a throwaway stack; nothing here is a real credential.

    T246_DIR=<dir> T111_MAIL_DIR=<dir> T246_BASE_URL=https://localhost backend/.venv/bin/python \
        frontend/tests/dicom-reference/make-accounts.py
"""

import email
import json
import os
import re
import secrets
import time
from email import policy
from pathlib import Path

import httpx

BASE = os.environ.get("T246_BASE_URL", "https://localhost:18443") + "/api/v1"
OUT = Path(os.environ["T246_DIR"])
MAIL = Path(os.environ["T111_MAIL_DIR"])
creds = json.loads((OUT / "creds.json").read_text())


def activation_token(address: str) -> str:
    """The token in the newest mail to `address`, waiting up to a minute for it."""
    deadline = time.time() + 60
    while time.time() < deadline:
        for path in sorted(MAIL.glob("*.eml"), reverse=True):
            message = email.message_from_bytes(path.read_bytes(), policy=policy.default)
            if address.lower() not in str(message["To"]).lower():
                continue
            body = message.get_body(preferencelist=("plain", "html"))
            found = re.search(r"/activation/([A-Za-z0-9_-]+)", body.get_content() if body else "")
            if found:
                return found.group(1)
        time.sleep(0.5)
    raise SystemExit(f"no activation mail to {address} arrived")


admin = httpx.Client(verify=False, timeout=60)
signed_in = admin.post(f"{BASE}/auth/login", json={"email": creds["sysadmin"], "password": creds["password"]})
signed_in.raise_for_status()
admin.headers["X-CSRF-Token"] = admin.cookies.get("medhub_csrf", "")

tag = secrets.token_hex(3)
for role, user_type in (("doctor", "DOCTOR"), ("patient", "PATIENT")):
    address = f"{role}-{tag}@e2e.example.com"
    created = admin.post(
        f"{BASE}/accounts",
        json={"email": address, "userType": user_type, "firstName": role.capitalize(), "surname": f"Viewer{tag}"},
    )
    created.raise_for_status()
    activated = httpx.post(
        f"{BASE}/activation/{activation_token(address)}",
        json={"accountId": created.json()["id"], "password": creds["password"], "confirmPassword": creds["password"]},
        verify=False,
        timeout=60,
    )
    activated.raise_for_status()
    creds[role] = address

fd = os.open(OUT / "creds.json", os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
with os.fdopen(fd, "w") as handle:
    handle.write(json.dumps(creds))
print("accounts made:", ", ".join(creds))
