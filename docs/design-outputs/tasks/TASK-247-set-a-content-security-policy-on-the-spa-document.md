---
id: "TASK-247"
type: task
title: "Set a Content-Security-Policy and a Referrer-Policy on the SPA document"
status: draft
version: "1.1"
author: "Carlos Santiago Liceras"
created: "2026-11-27"
updated: "2026-11-27"
links:
  - target: "SR-031"
    relation: implements
  - target: "RISK-001"
    relation: mitigates
  - target: "RISK-010"
    relation: mitigates
  - target: "CR-009"
    relation: relates_to
  - target: "PRB-097"
    relation: relates_to
  - target: "PRB-098"
    relation: relates_to
  - target: "TASK-102"
    relation: relates_to
  - target: "TS-011"
    relation: relates_to
  - target: "ADD-026"
    relation: relates_to
tags: ["phase:8-frontend-module-system-dicom", "issue:29", "infra", "security", "control:protective", "cr:CR-009"]
---

# TASK-247 — Set a Content-Security-Policy and a Referrer-Policy on the SPA document

- **Software item / unit:** SI-DEPLOY (ADD-026: reverse proxy and the frontend image's static server,
  `frontend/nginx.conf`). No application code change. ADD-026 (approved) gains the SPA CSP at its next
  revision in TASK-245's records pass.
- **Implements:** SR-031 AC 2 ("A `Content-Security-Policy` HTTP response header is set on all
  application pages"), for the application pages: today only API responses carry one
  (`backend/app/core/security_middleware.py`), the SPA document and its assets carry none (PRB-097);
  SR-031 AC 4 (`Referrer-Policy: strict-origin-when-cross-origin` on all responses) for the same pages,
  which carry nosniff and `X-Frame-Options` but no `Referrer-Policy` (PRB-098; decision of the human at
  the Plan gate, 2026-11-27).
- **Resolves:** PRB-097 and PRB-098, through CR-009 (the `resolves` links are on CR-009).
- **Mitigates:** RISK-001 (script injection in the SPA could read clinical data the signed-in user can
  see), RISK-010 (a compromised browser dependency cannot load code or send data to another origin).
- **Depends on:** TASK-102 (the viewer's worker, `.wasm` and blob needs are known and testable). Before
  TASK-245 and TASK-246. Parallel with TASK-103, TASK-242, TASK-243.
- **Size:** M (two nginx configs, one infra test file, two smoke-test checks, TS-011).

## Policy (ADR-0025 decision 6, plus the baseline directives)

```
default-src 'self'; script-src 'self' 'wasm-unsafe-eval' 'sha256-<theme script>'; worker-src 'self';
connect-src 'self'; img-src 'self' data: blob:; style-src 'self' <see below>; font-src 'self';
object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'
```

- `'sha256-…'` is the hash of the inline theme script in `frontend/index.html` as emitted into
  `dist/index.html` by `npm run build` (compute it from the built file, not the source, in case Vite
  changes whitespace). No `'unsafe-inline'` and no `'unsafe-eval'` in `script-src`.
- `style-src`: start from `'self'`. MUI/Emotion inserts `<style>` elements at run time; if the app does not
  render without it, the smallest working option is chosen and recorded here (a nonce is not available
  from static nginx, so `'unsafe-inline'` for styles only is the expected fallback; it does not allow
  script). Record which one and why.
- `worker-src 'self'`: the decode worker is a same-origin ES module worker (ADR-0025 decision 6). If the
  built loader still creates a `blob:` worker, stop and return it to the architect (it changes ADR-0025)
  rather than adding `blob:` silently.

## Referrer-Policy (SR-031 AC 4, PRB-098)

- Value `strict-origin-when-cross-origin`, the same string as `_SECURITY_HEADERS["Referrer-Policy"]` in
  `backend/app/core/security_middleware.py` (SR-031 AC 4 names it), on the SPA document and assets.
- The activation page keeps `Referrer-Policy: no-referrer` in the proxy's `location ~* ^/activat`
  (SR-043 AC 4, TASK-206: the token is a path segment). It is stricter than AC 4's value and is kept
  unchanged; if the human reads AC 4 as requiring the literal value on that page too, it goes back to the
  human (it would conflict with SR-043 AC 4), not changed here.

## Where it is set (both configs, one policy)

- `frontend/nginx.conf`: `add_header Content-Security-Policy "<policy>" always;` and
  `add_header Referrer-Policy "strict-origin-when-cross-origin" always;` in `location /`, so the document
  and assets carry both when the image is reached directly (CI, local runs).
- `infra/reverse-proxy/nginx.conf`: on the two locations that serve the SPA, `location /` and
  `location ~* ^/activat`, `proxy_hide_header Content-Security-Policy;` plus the same `add_header`, so
  exactly one policy reaches the browser and the proxy is the policy of record. In the same two locations
  `proxy_hide_header Referrer-Policy;` (the frontend image now sends one), then
  `add_header Referrer-Policy "strict-origin-when-cross-origin" always;` in `location /` and the existing
  `add_header Referrer-Policy "no-referrer" always;` in `/activat`, so exactly one value reaches the
  browser on each. Both locations then use
  `add_header`, which replaces the server-level headers, so HSTS, `X-Content-Type-Options` and
  `X-Frame-Options` are repeated there (the existing pattern of `/activat` and `@upload_too_large`).
  `/api/` keeps the backend's own API policy and `Referrer-Policy` untouched (no `add_header` and no
  `proxy_hide_header` for either there).
- Confirm `.wasm` is served as `application/wasm` through the proxy (TASK-102 checked the image).

## Tests (write first)

- `infra/tests/test_spa_csp.py` (unittest, like the other `infra/tests`): parses both nginx configs; the
  policy string is identical in `frontend/nginx.conf` and in both SPA locations of the proxy; each
  required directive is present; `script-src` has no `'unsafe-inline'`/`'unsafe-eval'`; the hash equals
  the SHA-256 of the inline script in `frontend/index.html` after the same normalisation the build
  applies (a theme-script edit without a policy update fails); the proxy SPA locations repeat HSTS,
  nosniff and `X-Frame-Options`; `/api/` has no `add_header Content-Security-Policy`.
  `Referrer-Policy`: the value in `frontend/nginx.conf` `location /` and in the proxy's `location /` is
  equal to the `Referrer-Policy` value read from `_SECURITY_HEADERS` in
  `backend/app/core/security_middleware.py` (a change on one side without the other fails); `/activat`
  keeps `no-referrer`; both proxy SPA locations hide the upstream `Referrer-Policy`; `/api/` sets none.
- `infra/smoke-test.sh`: `GET /` and `GET /activation/x` through the proxy return exactly one
  `Content-Security-Policy` header equal to the policy; `GET /` and a hashed asset under `/assets/` return
  exactly one `Referrer-Policy: strict-origin-when-cross-origin`, `GET /activation/x` exactly one
  `Referrer-Policy: no-referrer` (the existing activation check, extended to count one header);
  `GET /api/v1/health` (or `/healthz`) keeps the backend policy and its `Referrer-Policy`.

## Verification records

- **TS-011** (approved 1.7 → 1.8, approval record removed, `in_review`): add **TC-011.10** (`verifies`
  SR-031 AC 2 and AC 4 for application pages: exactly one CSP and exactly one `Referrer-Policy`, with the
  values above, from the config test and the smoke-test checks). Correct TC-011.1's scope statement: it
  shows the API responses' headers, not the SPA's (PRB-097 and PRB-098 Investigation).

## Verification

- `python3 -m unittest discover -s infra/tests` and `bash -n infra/smoke-test.sh` pass.
- Negative controls: remove the CSP header from the proxy `location /` → the new test and the smoke check
  fail; restore → they pass. Change the `Referrer-Policy` value in `frontend/nginx.conf` only, and
  separately drop `proxy_hide_header Referrer-Policy` from the proxy `location /` → the drift test fails
  (and, on a started stack, the smoke check sees two headers); restore → they pass.
- Started stack (`infra/` Compose, images built from the working tree, throwaway secrets): smoke test
  0 failed; in Chromium, Firefox and WebKit, sign in, open a clinical entry, upload and download an
  attachment, the activation page, and open a CT (Explicit VR LE), a JPEG-LS Lossless and a JPEG 2000
  Lossless study in the viewer (needs TASK-102): each works and the console shows no CSP violation.
- Frontend unchanged, but `npm run build` on Node 24.22.2 (H-7) to take the hash from `dist/index.html`.
- `traceability-check` on TASK-247, TS-011, PRB-097, PRB-098, CR-009, SR-031: 0 errors.

## Acceptance criteria

- [ ] Every SPA response through the proxy and from the frontend image carries exactly one CSP with the
      ADR-0025 directives and exactly one `Referrer-Policy` (the API's value; `no-referrer` on the
      activation page); the API keeps its own (SR-031 AC 2, AC 4; PRB-097, PRB-098).
- [ ] The app and the viewer work under it in the three engines with no violation; the policy and the
      theme-script hash are drift-tested (RISK-001, RISK-010).
- [ ] TC-011.10 written; PRB-097 and PRB-098 Resolution filled and `resolved` (never `closed`).

## Version history

- 1.0 (2026-11-27) — Created at the viewer phase Plan stage (Software Architect role) for decision H-4:
  fix PRB-097 in this phase under CR-009. `draft`.
- 1.1 (2026-11-27) — Plan gate decision of the human: the SPA `Referrer-Policy` (SR-031 AC 4, PRB-098)
  added under the same CR-009: the API's value on `location /` of both configs, `no-referrer` kept on the
  activation page, upstream header hidden in the proxy's SPA locations, drift test against
  `security_middleware.py`, smoke checks and TC-011.10 extended. Stays `draft`.
