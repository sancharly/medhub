"""Uploads the reference set to a started stack through the API (TASK-246): group, module, consent, one clinical entry
per object, the uploads in a random order for a series. Dev tooling; credentials are read from T246_DIR/creds.json
({"password", "sysadmin", "doctor", "patient"}: accounts the operator created for the run), never from the repository.
The ids are written to T246_DIR/map-<what>.json, which the Playwright specs read.

    backend/.venv/bin/python frontend/tests/dicom-reference/upload.py reference [case-id ...]
    backend/.venv/bin/python frontend/tests/dicom-reference/upload.py series20
    backend/.venv/bin/python frontend/tests/dicom-reference/upload.py ct150   # T246_CT150: the generate.py series output
"""
import json, os, sys, time
from pathlib import Path
import httpx

BASE = os.environ.get("T246_BASE_URL", "https://localhost:18443") + "/api/v1"
R = Path(__file__).resolve().parent
OUT = Path(os.environ["T246_DIR"])
creds = json.load(open(OUT / "creds.json"))


def client(email):
    c = httpx.Client(verify=False, timeout=300)
    r = c.post(f"{BASE}/auth/login", json={"email": email, "password": creds["password"]})
    r.raise_for_status()
    c.headers["X-CSRF-Token"] = c.cookies.get("medhub_csrf", "")
    return c

sysadmin, doctor, patient = client(creds["sysadmin"]), client(creds["doctor"]), client(creds["patient"])
ids = {}
for name, c in (("doctor", doctor), ("patient", patient)):
    ids[name] = c.get(f"{BASE}/me").json()["id"]
if sys.argv[1] == "reference" and len(sys.argv) == 2:
    group = sysadmin.post(f"{BASE}/groups", json={"name": "T246"}); group.raise_for_status(); gid = group.json()["id"]
    for who in ("doctor", "patient"):
        sysadmin.post(f"{BASE}/groups/{gid}/members", json={"accountId": ids[who]}).raise_for_status()
    sysadmin.put(f"{BASE}/groups/{gid}/modules/dicom-viewer", json={"enabled": True}).raise_for_status()
    patient.post(f"{BASE}/consents", json={"doctorId": ids["doctor"]}).raise_for_status()

mapping = {"patientId": ids["patient"], "cases": {}}

def entry(description):
    r = doctor.post(f"{BASE}/patients/{ids['patient']}/clinical-entries", json={"occurredAt": "2026-11-29T10:00:00Z", "description": description})
    r.raise_for_status()
    return r.json()["id"]

def upload(entry_id, path):
    with open(path, "rb") as f:
        r = doctor.post(f"{BASE}/clinical-entries/{entry_id}/attachments", files={"file": (Path(path).name, f.read(), "application/dicom")})
    r.raise_for_status()
    return r.json()["id"]

what = sys.argv[1]
if what == "reference":
    only = sys.argv[2:]
    old = json.load(open(OUT / "map-reference.json")) if only and (OUT / "map-reference.json").exists() else None
    if old:
        mapping = old
    for case in json.load(open(R / "cases.json"))["cases"]:
        if only and case["id"] not in only:
            continue
        e = entry(case["id"] + ("-r2" if only else ""))
        mapping["cases"][case["id"]] = {"entryId": e, "attachmentId": upload(e, R / "fixtures" / case["file"]), "filename": case["file"]}
elif what in ("series20", "ct150"):
    folder = R / "fixtures/series20" if what == "series20" else Path(os.environ["T246_CT150"])
    spec = json.load(open(folder / "series.json"))
    e = entry(what + "-r2")
    t = time.time()
    first = {}
    for name in spec["uploadOrder"]:  # a random upload order
        first[name] = upload(e, folder / name)
    mapping["cases"][what] = {"entryId": e, "attachments": first, "uploadSeconds": round(time.time() - t, 1)}
    if "multiframe" in spec:
        e2 = entry("multiframe150-r2")
        mapping["cases"]["multiframe"] = {"entryId": e2, "attachmentId": upload(e2, folder / spec["multiframe"])}
(OUT / f"map-{what}.json").write_text(json.dumps(mapping, indent=1))
print(what, "done", len(mapping["cases"]))
