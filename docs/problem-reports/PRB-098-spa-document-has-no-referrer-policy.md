---
id: "PRB-098"
type: problem-report
title: "The SPA document and its assets are served with no Referrer-Policy"
status: resolved
version: "1.2"
author: "Carlos Santiago Liceras"
created: "2026-11-27"
updated: "2026-11-28"
criticality: minor
links: []
tags: ["security", "infra", "frontend", "found-in:issue-29-plan", "cr:CR-009"]
---

# PRB-098 — The SPA document and its assets are served with no Referrer-Policy

## Observed

Found at the viewer phase Plan gate (GitHub sancharly/medhub#29, 2026-11-27), next to PRB-097, and
noted out of scope in CR-009 1.0. SR-031 AC 4 requires `X-Content-Type-Options: nosniff`,
`X-Frame-Options: DENY` and `Referrer-Policy: strict-origin-when-cross-origin` "on all responses". The
SPA document (`index.html`) and its JavaScript and CSS assets carry the first two (set by the reverse
proxy) but no `Referrer-Policy`. The API responses carry it.

## Impact

The browser applies its own default referrer policy to navigations and requests started from the SPA.
Current Chromium, Firefox and WebKit default to `strict-origin-when-cross-origin`, the same value SR-031
AC 4 names, so with these engines no SPA path (which holds clinical-entry and attachment identifiers,
never patient names) is sent to another origin today. The behaviour depends on a browser default instead
of a header MedHub sets, and SR-031 AC 4 is not met for the application pages.

## Investigation

- `frontend/nginx.conf` (`location /`, lines 10 to 12) sets no response header.
- `infra/reverse-proxy/nginx.conf` sets HSTS, `X-Content-Type-Options` and `X-Frame-Options` at server
  level (lines 42 to 46), no `Referrer-Policy`; `location /` (lines 109 to 111) only proxies to
  `frontend:8080`, so the SPA document and assets get no `Referrer-Policy`.
- `location ~* ^/activat` (lines 64 to 71) sets `Referrer-Policy "no-referrer"`. That is deliberate and
  stricter than SR-031 AC 4: the activation token is a path segment, and no Referer may carry it
  (SR-043 AC 4, TASK-206); `infra/smoke-test.sh` (lines 561 to 579) checks it.
- `backend/app/core/security_middleware.py` line 28 sets `Referrer-Policy:
  strict-origin-when-cross-origin` in `_SECURITY_HEADERS`, on FastAPI responses only (`/api/`,
  `/healthz`).
- TS-011 TC-011.1 (`backend/tests/api/test_security_headers.py`) runs against the FastAPI `TestClient`,
  so it verifies AC 4 for the API only. No test covers the SPA's `Referrer-Policy`.
- Root cause: the same as PRB-097. The security headers were first built in the backend middleware; the
  SPA's static serving (commit c074981) and the proxy's SPA location were added without them, and the
  verification covered only the backend.
- Also observed, not part of the SPA: the proxy's own 400 for an over-limit upload
  (`location @upload_too_large`, lines 94 to 101) repeats HSTS, nosniff and `X-Frame-Options` but not
  `Referrer-Policy`. It is a short problem+json body with no links. The human decided
  (2026-11-28) that CR-009 covers it: it gets the CSP and `Referrer-Policy` too, in TASK-247.

## Safety evaluation

- Data integrity and clinical function: not affected. The header limits what URL information leaves the
  origin; the SPA's URLs carry opaque identifiers, not names or clinical content.
- Criticality `minor`: a required header (SR-031 AC 4) is missing on the application pages, but the
  target browsers' default policy equals the required value, so no extra disclosure happens with them;
  the other controls (server-side authorization, `HttpOnly` cookie, the activation page's
  `no-referrer`) stand.
- Released versions: no `release` record exists, so no version in use is affected and no notification is
  needed.

## Resolution

Implemented by TASK-247 under CR-009 (working tree, not committed yet): `Referrer-Policy:
strict-origin-when-cross-origin` (the value of `_SECURITY_HEADERS` in
`backend/app/core/security_middleware.py`) in `location /` of `frontend/nginx.conf` and of
`infra/reverse-proxy/nginx.conf`, and in the proxy's `@upload_too_large`; the activation page keeps
`no-referrer` (SR-043 AC 4); `proxy_hide_header Referrer-Policy` in both proxy SPA locations. Verified on
a scratch Compose stack (project `t247`, images built from the working tree): `curl` showed exactly one
`Referrer-Policy` on `/`, on a hashed asset, on `/activation/x` (`no-referrer`) and on the over-limit 400;
`infra/smoke-test.sh` 89 passed, 0 failed, and with `proxy_hide_header Referrer-Policy` removed the two new
checks failed on 2 headers; `python3 -m unittest discover -s infra/tests` passes (`test_spa_csp.py`, TS-011
TC-011.10), with the drift negative controls recorded in TASK-247. Status `resolved` (verified in the working tree; the human closes it in MedTrace after the merge, never set to `closed` here).

## Source

Viewer phase Plan gate, decision of the human (2026-11-27): add the missing SPA `Referrer-Policy` to
TASK-247 under CR-009.

## Version history

- 1.0 (2026-11-27) — Created at the viewer phase Plan gate (Software Architect role). `open`, `minor`.
- 1.1 (2026-11-28) — TASK-247: Resolution filled (verified in the working tree); the over-limit 400 is in CR-009's scope (human decision). `open`.
- 1.2 (2026-11-28) — TASK-247 verified on a fresh stack with no violation in Chromium: `resolved`.
