---
id: "PRB-097"
type: problem-report
title: "The SPA document and its assets are served with no Content-Security-Policy"
status: resolved
version: "1.3"
author: "Carlos Santiago Liceras"
created: "2026-11-27"
updated: "2026-11-29"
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

Implemented by TASK-247 under CR-009 (working tree, not committed yet): one `Content-Security-Policy` on
the SPA in `location /` of `frontend/nginx.conf` and, as the policy of record, in the proxy's `location /`,
`location ~* ^/activat` and `@upload_too_large`, with `proxy_hide_header Content-Security-Policy` in the two
SPA locations. Policy: ADR-0025 decision 6 plus the baseline directives, the SHA-256 of the inline theme
script, and `style-src 'self' 'unsafe-inline'` (Emotion's `<style>` elements are blocked under `'self'`,
evidence in TASK-247). Verified on a scratch stack (project `t247`): `curl` showed one policy on `/`, an
asset, `/activation/x` and the over-limit 400; `infra/smoke-test.sh` 89 passed, 0 failed; in Chromium the
app, the DICOM viewer (Explicit VR LE, JPEG Lossless `.4.70`, JPEG-LS `.4.80`, JPEG 2000 `.4.90`, a
five-slice series, window/level), attachment upload and download, and the activation page work with no
violation. A first run showed one `font-src` report for a font Vite inlined as a `data:` URL; `build.assetsInlineLimit`
in `frontend/vite.config.ts` now keeps fonts as same-origin files (human decision, TASK-247; guarded by
`frontend/tests/viteConfig.test.ts`), so `font-src 'self'` stays strict. QA re-checked the policy in headless Firefox 161 (app pages, activation page, viewer on Explicit VR LE, `.4.70`, `.4.80`, `.4.90`, a five-slice series, window/level): 0 violations, one header pair everywhere. Chromium and Firefox are done; WebKit is in TASK-246 (human decision, 2026-11-29). Drift test
`infra/tests/test_spa_csp.py` (TS-011 TC-011.10) with negative controls. Status `resolved` (verified in the
working tree; the human closes it in MedTrace after the merge, never set to `closed` here).

## Source

Viewer phase Plan stage, decision H-4 of the human (2026-11-27): open a PRB and fix it in this phase.

## Version history

- 1.0 (2026-11-27) — Created at the viewer phase Plan stage (Software Architect role). `open`, `major`.
- 1.1 (2026-11-28) — TASK-247: Resolution filled (working tree, one open font-src question).
- 1.2 (2026-11-28) — TASK-247: Resolution filled, verified in the working tree (Chromium, no violation). `resolved`.
- 1.3 (2026-11-29) — QA round 1: Firefox evidence added; WebKit moves to TASK-246. `resolved`.
