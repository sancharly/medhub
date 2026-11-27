---
id: "PRB-097"
type: problem-report
title: "The SPA document and its assets are served with no Content-Security-Policy"
status: open
version: "1.0"
author: "Carlos Santiago Liceras"
created: "2026-11-27"
updated: "2026-11-27"
criticality: major
links: []
tags: ["security", "infra", "frontend", "found-in:issue-29-plan", "cr:CR-009"]
---

# PRB-097 — The SPA document and its assets are served with no Content-Security-Policy

## Observed

Found by the Software Architect at the viewer phase Plan stage (GitHub sancharly/medhub#29, 2026-11-27)
while working out what the DICOM viewer's workers and WebAssembly need from a CSP (ADR-0025 decision 6).
SR-031 AC 2 requires a `Content-Security-Policy` response header "on all application pages". The
application pages (the SPA's `index.html`, its JavaScript and CSS assets, and the activation page) are
served with none; only the API responses carry one.

## Impact

The browser applies no restriction on where the SPA may load scripts from, connect to or be framed by
(beyond `X-Frame-Options`). If any script injection became possible (a future rendering defect, a
compromised npm dependency in the bundle), nothing would stop it running or sending data to another
origin. No exploitable injection is known: React escapes rendered text and no `dangerouslySetInnerHTML`
is used for user data. SR-031 AC 2 is not met for the pages that hold clinical data.

## Investigation

- `frontend/nginx.conf` (the frontend image's static server, `location /`) sets no response header.
- `infra/reverse-proxy/nginx.conf` sets HSTS, `X-Content-Type-Options` and `X-Frame-Options` at server
  level (lines 42 to 46) and repeats them in `location ~* ^/activat` (lines 63 to 70); no location adds a
  `Content-Security-Policy`, and `location /` (line 109) only proxies to `frontend:8080`.
- `backend/app/core/security_middleware.py` builds `_CSP` and sets it in `_SECURITY_HEADERS` on responses
  of the FastAPI application only, i.e. on `/api/` and `/healthz`, never on the SPA, which the backend does
  not serve.
- TS-011 TC-011.1 (`backend/tests/api/test_security_headers.py`, "Security headers are present on every
  response") runs against the FastAPI `TestClient`, so it verifies the API responses and was read as
  covering SR-031 AC 2 as a whole. No test covers the SPA's headers; `infra/tests` and
  `infra/smoke-test.sh` contain no CSP check.
- Root cause: the CSP was implemented where the other security headers were first implemented (the
  backend middleware), and the SPA's static serving was added later (commit c074981, nginx SPA routing)
  without carrying the header over; the verification covered only the backend.

## Safety evaluation

- Data integrity and clinical function: not directly affected; the missing header is a defence-in-depth
  control against script injection, which could lead to disclosure of clinical data (RISK-001) or abuse
  of a compromised dependency (RISK-010).
- Criticality `major`: a required security control (SR-031 AC 2) is absent on every page that displays
  clinical data, and the viewer phase adds about 63 browser packages, WebAssembly and workers (ADR-0025)
  that raise the value of the control. Not `critical`: no exploitable injection is known and the other
  controls (server-side authorization, `HttpOnly` session cookie, CSRF tokens, React escaping) stand.
- Released versions: no `release` record exists, so no version in use is affected and no notification is
  needed.

## Resolution

Not resolved yet. Planned in CR-009 by TASK-247 (viewer phase #29): set the ADR-0025 decision 6 policy on
the SPA in `frontend/nginx.conf` and on the SPA locations of `infra/reverse-proxy/nginx.conf`, verified by
TS-011 TC-011.10 (config test, smoke test) and a started-stack check in three browser engines.

## Source

Viewer phase Plan stage, decision H-4 of the human (2026-11-27): open a PRB and fix it in this phase.

## Version history

- 1.0 (2026-11-27) — Created at the viewer phase Plan stage (Software Architect role). `open`, `major`.
